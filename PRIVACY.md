# Privacy Policy — Alarm Volume

Last updated: 2026-12-24

Alarm Volume is a standalone Zepp OS mini-app that runs entirely on your smartwatch.

## Data Collection & Storage

- **No personal data collected:** Alarm Volume does not collect, transmit, or share any personal information, health metrics, location data, or usage analytics.
- **No network access:** The app makes no network requests and has no companion phone/cloud service.
- **Local settings only:** Your configured alarm hour, minute, active weekdays, lead time, mute time, OS alarm IDs, and the latest local volume-change status are stored exclusively on your watch using Zepp OS `LocalStorage`.
- **Permissions used:**
  - `device:os.alarm` — schedules and cancels the two local background wake-ups that raise and lower system volume.
  - `device:os.local_storage` — saves your schedule settings and last execution status locally on the watch.

## Data Deletion

Uninstalling Alarm Volume from your watch removes its local storage data and scheduled alarms.

## Contact

For questions or bug reports, open an issue on [GitHub Issues](https://github.com/bihius/amazfit-alarm-volume/issues).
