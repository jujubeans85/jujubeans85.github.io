import AVFoundation
import Combine
import Foundation
import MessageUI
import SwiftUI
import UIKit

struct PhonePerson: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var number: String
    var notify: Bool
}

enum PhoneNumber {
    /// Accept common printed formatting, but never pass service codes or other URL data to Phone.
    static func normalized(_ input: String) -> String? {
        let rejected = CharacterSet(charactersIn: " +()-0123456789.").inverted
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.rangeOfCharacter(from: rejected) == nil else { return nil }
        let dial = trimmed.filter { "0123456789+".contains($0) }
        let digits = dial.hasPrefix("+") ? String(dial.dropFirst()) : dial
        guard (3...15).contains(digits.count), digits.allSatisfy({ "0123456789".contains($0) }) else { return nil }
        return dial
    }
}

@MainActor
final class DeviceServices: ObservableObject {
    enum RadioStatus: Equatable {
        case stopped, connecting, playing
    }

    @Published private(set) var torchOn = false
    @Published private(set) var radio: RadioStatus = .stopped
    @Published var radioError: String?
    @Published var torchError: String?

    private var lamp: AVCaptureDevice?
    private var player: AVPlayer?
    private var playbackObservation: NSKeyValueObservation?
    private var itemObservation: NSKeyValueObservation?
    private var interruption: NSObjectProtocol?
    private var routeChange: NSObjectProtocol?
    private var failureNotice: NSObjectProtocol?
    private var readinessTimeout: Task<Void, Never>?
    private var playbackID: UUID?
    private var ownsAudioSession = false

    init() {
        // A phone call or unplugged headphones should leave the radio quietly stopped.
        interruption = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] notice in
            let value = (notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue
            guard value == AVAudioSession.InterruptionType.began.rawValue else { return }
            Task { @MainActor in self?.stopRadio() }
        }
        routeChange = NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] notice in
            let value = (notice.userInfo?[AVAudioSessionRouteChangeReasonKey] as? NSNumber)?.uintValue
            guard value == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
            Task { @MainActor in self?.stopRadio() }
        }
    }

    deinit {
        if let interruption { NotificationCenter.default.removeObserver(interruption) }
        if let routeChange { NotificationCenter.default.removeObserver(routeChange) }
        if let failureNotice { NotificationCenter.default.removeObserver(failureNotice) }
        readinessTimeout?.cancel()
    }

    func toggleTorch() {
        let device = lamp ?? AVCaptureDevice.default(for: .video)
        guard let device, device.hasTorch, device.isTorchAvailable else {
            torchOn = false
            torchError = "The torch is unavailable. You can also use the torch in iPhone Control Centre."
            return
        }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            if device.torchMode == .on {
                device.torchMode = .off
            } else {
                try device.setTorchModeOn(level: 0.65)
            }
            lamp = device
            torchOn = device.torchMode == .on
        } catch {
            torchError = "The torch is busy. Try again, or use the torch in Control Centre."
        }
    }

    func syncTorch() {
        torchOn = lamp?.torchMode == .on
    }

    func releaseTorch() {
        guard let device = lamp, torchOn else { return }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            device.torchMode = .off
        } catch {
            // Rear cameras may already be released when the app goes to the background.
        }
        syncTorch()
    }

    func playRadio(_ url: URL) {
        stopRadio()
        radioError = nil
        guard url.scheme?.lowercased() == "https", url.host != nil else {
            radioError = "There’s no radio stream set up. Try the 2GB website."
            return
        }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default)
            try session.setActive(true)
            ownsAudioSession = true
        } catch {
            radioError = "The speaker is busy. Try again after your call."
            return
        }
        let id = UUID()
        let item = AVPlayerItem(url: url)
        let newPlayer = AVPlayer(playerItem: item)
        player = newPlayer
        playbackID = id
        radio = .connecting
        playbackObservation = newPlayer.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in self?.refreshRadio(id) }
        }
        itemObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] _, _ in
            Task { @MainActor in self?.refreshRadio(id) }
        }
        failureNotice = NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.radioFailed(id) }
        }
        armTimeout(id)
        newPlayer.play()
    }

    private func refreshRadio(_ id: UUID) {
        guard id == playbackID, let player else { return }
        if player.currentItem?.status == .failed {
            radioFailed(id)
            return
        }
        if player.timeControlStatus == .playing {
            radio = .playing
            readinessTimeout?.cancel()
            readinessTimeout = nil
        } else if radio != .stopped {
            radio = .connecting
            if readinessTimeout == nil { armTimeout(id) }
        }
    }

    private func armTimeout(_ id: UUID) {
        readinessTimeout?.cancel()
        readinessTimeout = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: 20_000_000_000) } catch { return }
            guard !Task.isCancelled, self?.radio == .connecting else { return }
            self?.radioFailed(id)
        }
    }

    private func radioFailed(_ id: UUID) {
        guard id == playbackID else { return }
        stopRadio()
        radioError = "2GB could not connect. Check the internet or try the station’s website."
    }

    func stopRadio() {
        playbackID = nil
        readinessTimeout?.cancel()
        readinessTimeout = nil
        if let failureNotice { NotificationCenter.default.removeObserver(failureNotice) }
        failureNotice = nil
        playbackObservation = nil
        itemObservation = nil
        player?.pause()
        player = nil
        radio = .stopped
        if ownsAudioSession {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            ownsAudioSession = false
        }
    }
}

struct MessageDraft: Identifiable {
    let id = UUID()
    let recipients: [String]
    let body: String
}

struct MessageEditor: UIViewControllerRepresentable {
    let draft: MessageDraft
    let finished: (MessageComposeResult) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(finished) }

    func makeUIViewController(context: Context) -> MFMessageComposeViewController {
        let controller = MFMessageComposeViewController()
        controller.messageComposeDelegate = context.coordinator
        controller.recipients = draft.recipients
        controller.body = draft.body
        return controller
    }

    func updateUIViewController(_ controller: MFMessageComposeViewController, context: Context) {}

    final class Coordinator: NSObject, MFMessageComposeViewControllerDelegate {
        let finished: (MessageComposeResult) -> Void
        init(_ finished: @escaping (MessageComposeResult) -> Void) { self.finished = finished }
        func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
            finished(result)
        }
    }
}
