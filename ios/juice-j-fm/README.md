# JUICE J FM

[Open the booth](https://jujubeans85.github.io/ios/juice-j-fm/) · [Play the demo station](https://jujubeans85.github.io/ios/juice-j-fm/listen/)

## Send a station

1. Open **Local radio** in the booth and add your music. For DJ breaks, record or import a take in **Mic booth**, then select **My recorded drops** in Local radio.
2. Choose **Share station**, select **Local radio set** and check the running order. The shared set includes your chosen tracks and the finished FM breaks with their music beds.
3. Choose **Create listener link**. The station owner approves publishing when prompted. Once the upload finishes, copy or send the link. Anyone with it can press Play in their browser.

For a file transfer, choose **Prepare station file** and download or send the resulting `.juice-radio` file along with the player link. The recipient saves the file, opens the player, chooses **Open station file**, then presses Play. The file contains the full audio and running order.

The four original demo tracks have a ready-to-send link. A **Selected Spotify edition** link opens a Spotify playlist in the player. Spotify handles that audio. To send a continuous set with your own DJ breaks, use Local radio with audio files you can share.

Audio you import and raw mic takes stay in the booth until you choose what to share. Each published link or exported file captures one running order. Share again after changing the set.

## Local use

Run `python3 -m http.server 8000` from this directory, then open `http://localhost:8000/` for the booth or `http://localhost:8000/listen/` for the listener. The microphone requires HTTPS or localhost. For Apple silicon voice rendering and Spotify edition tools, see [Start Here](mac/Start%20Here.txt).

The [station publishing service](service/) streams the audio for hosted listener links.
