# Alarm Volume (Zepp OS)

A standalone Zepp OS 3.0+ mini-app for round 480px Amazfit watches (e.g., Amazfit GTR 4, Amazfit Balance) that raises system volume to `100` shortly before your native alarm fires and lowers it back down afterwards.

Keep your watch quiet all day and night without sleeping through your morning native alarm (including Zepp's sleep-phase early-wake window). The app never replaces or modifies the native alarm itself.

![Alarm Volume screenshot](store/screenshot-1.png)

## How it works

1. Set your **native alarm** in the watch's Clock/Alarm app as usual.
2. In **Alarm Volume**, set the matching **Hour / Minute** (5-minute steps), **Days of week**, **Lead** (`5m`–`60m` before the alarm), and **Mute** (`1m`–`30m` after the alarm), then tap **Save**.
3. Two local weekly `@zos/alarm` wake-ups are scheduled:
   - `app-service/volume-up` raises system volume to `100` at `alarm - lead`.
   - `app-service/volume-down` lowers system volume using a safe mute ladder (`0, 1, 3, 5, 10, 20`) at `alarm + mute` (some Zepp OS firmwares reject `setVolume(0)` from an App Service, so the lowest accepted level is applied automatically).

## Supported devices

- Zepp OS **3.0+**
- Round **480px** screen (`st: "r"`, `dw: 480` in `app.json`)

## Install

Submitted to the Zepp App Store (`appId: 1144787`, v`1.0.0`, currently **Under Review**).

Until it is listed, you can build and sideload it with the Zepp developer tools below.

## Build & local deploy

Requires the global `zeus` CLI (`npm i -g @zeppos/zeus-cli`).

```bash
npm install
zeus dev      # local dev build
zeus bridge   # connect to Zepp app Developer Mode over Wi-Fi
zeus build    # generates .zab package in dist/
```

## Privacy

Alarm Volume runs 100% locally on your watch with zero network access, telemetry, or companion service. See [PRIVACY.md](PRIVACY.md) for details.

## Bug reports & feedback

Found a bug or tested it on another round 480px Amazfit watch? Please open an issue in [GitHub Issues](https://github.com/bihius/amazfit-alarm-volume/issues) with your watch model, Zepp OS version, and what happened.

## License

[MIT](LICENSE)
