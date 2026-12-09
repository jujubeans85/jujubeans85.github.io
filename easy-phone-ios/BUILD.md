# Build My Phone on a Mac

The Xcode project includes its source files, icon, offline conversation script and shared MaPhone scheme. Its minimum device version is iOS 17. Open the folder as a complete unit. The simulator build needs no Apple account.

1. Open **MaPhone.xcodeproj** in Xcode. Use Xcode 26 or later for the current iPhone SDK and install the iOS platform if Xcode asks.
2. Select **MaPhone** and an **iPhone simulator** in the toolbar. Click **Run**. You can also double-click **Build-Simulator.command** to compile and check the bundle. Running `bash Build-Simulator.command --smoke` also selects an available iPhone simulator, boots it, launches the app, checks that it stays open, and confirms visible home controls from its screenshot. The script prints the folder containing the PNG and zipped simulator app. Running `bash Build-Simulator.command --open` from this directory also installs the app on an already-booted simulator.
3. For a real phone, connect the unlocked iPhone to the Mac and trust the Mac when asked. Select the **MaPhone** project, select its **MaPhone** target, then open **Signing & Capabilities**. Choose your own development team and a unique bundle identifier. Use the same team and identifier for future updates.
4. Choose the connected iPhone as the destination and click **Run**. Follow Xcode’s prompt to enable Developer Mode on the test phone if needed. For ongoing family use, see the distribution options and acceptance test in the top-level setup guide.

The project uses Apple system frameworks. There are no package dependencies, server credentials, test phone numbers, or signing certificates in the project. The Simulator can exercise navigation, chat, contact entry and configuration. Check the torch, calls, SMS, radio, Siri keyboard dictation and Assistive Access on your family member’s iPhone. Use your own second phone for calling and texting during setup.

**Text messages** asks iOS to open Messages. iOS chooses the opening screen. If the handoff is blocked and this iPhone can compose a message, the app offers a blank new text. To read replies in Assistive Access, include Apple Messages in its allowed apps.

The Info.plist opts into full-screen presentation above the system Back button in Assistive Access. The final tap to start a call or send a message belongs to iOS or to the person using the device. If system app handoffs are restricted in Assistive Access, use its **Calls** and **Messages** apps and configure allowed contacts there. The acceptance test in the setup guide covers these handoffs.

[Apple’s guide to running your app on a device](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device) · [Assistive Access design](https://developer.apple.com/documentation/accessibility/optimizing-your-app-for-assistive-access)
