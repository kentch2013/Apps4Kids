# Rhythm Match Audio & Clap Setup Guide

Rhythm Match is designed for **hands-free physical clapping** (`Clap (Mic On)` default): tap once to start, hear the steady acoustic groove, and clap on Beat 1.

If a specific desktop audio driver mutes music playback after microphone capture starts, use the 1-tap **Audio Rescue** button (`No Sound? Tap to Fix Audio`) in-game or apply the OS/device setup steps below.

---

## 1. Windows PC / Realtek Headset 2-Second Mute Fix

On some Windows machines with Realtek Audio drivers (especially wired TRRS headsets or Bluetooth hands-free headsets), Chromium's WASAPI full-duplex stream can be ducked or muted by Windows APO audio enhancements ~2 seconds after `getUserMedia()` starts.

### Recommended Windows Fixes (`mmsys.cpl`)
1. Press **`Win + R`**, type **`mmsys.cpl`**, and press **Enter** to open the classic **Sound** control panel.
2. **Playback tab -> Realtek Headphones / Speakers -> Properties:**
   - **Enhancements** (or **Advanced** tab -> *Audio Enhancements*): uncheck / disable **Enable audio enhancements** (including Realtek Audio Console / Waves MaxxAudio / Nahimic / DTS effects).
   - **Advanced** tab: uncheck **Allow applications to take exclusive control of this device**.
3. **Recording tab -> Realtek Microphone -> Properties:**
   - **Advanced** tab: uncheck **Enable audio enhancements** and **Allow applications to take exclusive control of this device**.
4. **Communications tab:**
   - Select **Do nothing** (prevents Windows from ducking or muting playback when a mic stream opens).
5. **Alternative quick checks on Windows:**
   - Route playback to a **non-Realtek output** (e.g., monitor speakers over NVIDIA/AMD HDMI or USB speakers) while keeping a separate mic input.
   - Test in **Firefox** (uses the `cubeb` audio backend instead of Chromium's WASAPI pipeline).
   - In-game fallback: tap **`No Sound? Tap to Fix Audio`** (`#rhythmAudioRescueBtn`) to abort mic capture, switch to **Tap / Spacebar (Optional)**, and automatically reload directly into Rhythm Match with clean playback.

---

## 2. Mobile / iPhone Local Playtesting

To playtest hands-free clapping on a phone or tablet (`375x667` portrait layout) over local HTTPS:

1. Start the local staging server from the repository root:
   ```bash
   npm run stage:live
   ```
2. Open the printed local URL on your iPhone/iPad or Android device (same Wi-Fi network) and grant microphone permission once when prompted.
3. Keep the device speaker unmuted (physical mute switch off on iPhone) and place the device on a table so your child can clap freely with both hands.
4. Use the in-game **Settings Drawer** to adjust **Mic Sensitivity**, pick a groove, or switch between **Clap (Mic On)** and **Tap / Spacebar (Optional)**.

---

## 3. Future Native iOS App Store Audio Contract (`AVAudioSession`)

When packaging Apps4Kids for the iOS App Store (Capacitor / native WKWebView wrapper), configure `AVAudioSession` on app launch and before starting Rhythm Match so speaker volume stays loud and full-duplex clapping never drops to the earpiece or low-bitrate HFP:

- **Category:** `.playAndRecord`
- **Mode:** `.default` (do **not** use `.voiceChat`, which forces earpiece routing and aggressive echo cancellation that suppresses hand claps)
- **Options:** `[.defaultToSpeaker, .allowBluetoothA2DP]`
- **Rationale:** `.defaultToSpeaker` guarantees music plays through the main bottom speaker instead of the quiet phone earpiece; `.allowBluetoothA2DP` preserves high-quality stereo music on Bluetooth speakers/headphones without forcing SCO/HFP downgrade.
