# Rhythm Match Audio & Clap Setup Guide

Rhythm Match is designed for **hands-free physical clapping** (`Clap (Mic On)` default): tap once to start, hear the steady acoustic groove, and clap on Beat 1.

If a specific desktop audio driver mutes music playback after microphone capture starts, use the 1-tap **Audio Rescue** button (`No Sound? Tap to Fix Audio`) in-game or apply the OS/device setup steps below.

---

## 1. Windows PC / Realtek Headset 2-Second Mute Fix

On Windows laptops with Realtek Audio drivers (especially Acer Nitro, ASUS, Dell, or wired TRRS headsets), OEM voice utilities and Windows APO audio enhancements can mute Rhythm Match's instrumental marimba melody ~2 seconds after `getUserMedia()` starts, and microphone AI filtering can suppress hand claps.

### Step 1 (Primary Fix): Disable OEM AI Noise Reduction
Even when classic Windows Sound settings are changed, OEM audio consoles automatically re-engage AI noise suppression whenever any browser opens a microphone—classifying pure instrumental marimba music as background noise and muting speaker playback to `-100 dBFS`:

1. **Acer Nitro / Acer Laptops (`Acer Purified Voice Console`):**
   - Open **Acer Purified Voice Console** from the Start menu.
   - Turn **OFF** **Speaker AI Noise Reduction** (stops the driver from muting the marimba melody on headphones/speakers).
   - Turn **OFF** **Microphone AI Noise Reduction** (stops the driver from filtering out hand claps).
2. **Realtek / ASUS / Dell Audio Consoles:**
   - Open **Realtek Audio Console** (or ASUS Two-Way AI Noise Cancelation / Dell Optimizer / Waves MaxxAudio / Nahimic / DTS).
   - Disable both **Speaker / Output AI Noise Reduction** and **Microphone AI Noise Reduction / Acoustic Echo Cancellation**.
3. **Quick hardware check:** Switch playback from a wired headset to built-in speakers, HDMI monitor speakers, or USB speakers if an OEM headset profile still filters music.

### Step 2: Classic Windows Sound Settings (`mmsys.cpl`)
1. Press **`Win + R`**, type **`mmsys.cpl`**, and press **Enter** to open the classic **Sound** control panel.
2. **Playback tab -> Realtek Headphones / Speakers -> Properties:**
   - **Enhancements** (or **Advanced** tab -> *Audio Enhancements*): uncheck / disable **Enable audio enhancements**.
   - **Advanced** tab: uncheck **Allow applications to take exclusive control of this device**.
3. **Recording tab -> Realtek Microphone -> Properties:**
   - **Advanced** tab: uncheck **Enable audio enhancements** and **Allow applications to take exclusive control of this device**.
4. **Communications tab:**
   - Select **Do nothing** (prevents Windows from ducking or muting playback when a mic stream opens).
5. **Alternative quick checks on Windows:**
   - Test in **Firefox** (uses the `cubeb` audio backend instead of Chromium's WASAPI pipeline).
   - In-game fallback: open **Settings -> Audio Help** or tap **`Sound cut out? Switch to Tap`** (`#rhythmAudioRescueBtn`) to abort mic capture, switch to **Tap / Spacebar (Optional)**, and automatically reload directly into Rhythm Match with clean playback.

---

## 2. iPhone / iPad / macOS Audio Setup & Safari `navigator.audioSession`

1. **Control Center Mic Mode (iOS 15+ / iPadOS / macOS):**
   - While Rhythm Match is playing, swipe open **Control Center** (or click the orange microphone icon in the macOS menu bar).
   - Set **Mic Mode -> Standard** (do **not** use *Voice Isolation*, which aggressively filters out hand claps).
   - Disconnect Bluetooth headsets if music sounds muffled or drops to low-bitrate hands-free audio.
2. **Shipped Web Audio Hardening (`web-poc/shared/mic-rhythm.js`):**
   - Rhythm Match requests `voiceIsolation: false` alongside `echoCancellation: false`, `noiseSuppression: false`, and `autoGainControl: false` (with automatic fallback if a browser rejects `voiceIsolation`).
   - On Safari 16.4+ (`navigator.audioSession`), Rhythm Match automatically sets `navigator.audioSession.type = "play-and-record"` during mic capture and resets `"playback"` -> `"auto"` on teardown so full-fidelity speaker playback is restored cleanly.
3. **Mobile / iPhone Local Playtesting:**
   - Start the local staging server from the repository root:
     ```bash
     npm run stage:live
     ```
   - Open the printed local URL on your iPhone/iPad or Android device (same Wi-Fi network) and grant microphone permission once when prompted.
   - Keep the device speaker unmuted (physical mute switch off on iPhone) and place the device on a table so your child can clap freely with both hands.
   - Use the in-game **Settings Drawer** to adjust **Mic Sensitivity**, pick a groove, view **Audio Help**, or switch between **Clap (Mic On)** and **Tap / Spacebar (Optional)**.

---

## 3. Future Native iOS App Store Audio Contract (`AVAudioSession`)

When packaging Apps4Kids for the iOS App Store (Capacitor / native WKWebView wrapper), configure `AVAudioSession` on app launch and before starting Rhythm Match so speaker volume stays loud and full-duplex clapping never drops to the earpiece or low-bitrate HFP:

- **Category:** `.playAndRecord`
- **Mode:** `.measurement` (disables Apple voice processing, automatic gain control, and clap-suppressing filters; do **not** use `.voiceChat`, which forces earpiece routing and aggressive echo cancellation)
- **Options:** `[.defaultToSpeaker, .allowBluetoothA2DP]`
- **Rationale:** `.measurement` preserves raw acoustic transients for accurate preschool hand-clap onset detection; `.defaultToSpeaker` guarantees music plays through the main bottom speaker instead of the quiet phone earpiece; `.allowBluetoothA2DP` preserves high-quality stereo music on Bluetooth speakers/headphones without forcing SCO/HFP downgrade.
