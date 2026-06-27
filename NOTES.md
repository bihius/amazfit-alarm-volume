# Alarm Volume — design notes & decision log

## Goal

Amazfit GTR 4 mini-app that raises system volume to 100 shortly before the
*native* alarm fires and mutes it back to 0 shortly after, to cover the
native alarm's sleep-phase early-wake window. The native alarm itself is
left untouched because it uses Zepp's intelligent sleep-phase wake-up —
this app never calls the alarm-ringing APIs, it only schedules two extra
"volume nudge" wake-ups around the user's configured time.

## Architecture

- `page/index.js` — UI: set hour/minute, day-of-week mask, lead time
  (minutes before alarm to raise volume) and mute time (minutes after
  alarm to mute), Save, and Test ON/OFF buttons for manually poking the
  system volume from the page context.
- `utils/schedule.js` — computes the next occurrence of the configured
  alarm time across the day mask, then schedules two `@zos/alarm` entries:
  `app-service/volume-up` at `alarmTime - lead` and `app-service/volume-down`
  at `alarmTime + mute`, both repeating weekly via `REPEAT_WEEK` + a
  week-day bitmask.
- `app-service/volume-up.js`, `app-service/volume-down.js` — tiny
  `AppService` handlers launched by the OS alarm scheduler in "Single
  Execution" mode. Each just sets the system volume via `@zos/media`.
- `utils/fireLog.js` — persists a small diagnostic record (via
  `@zos/storage` `LocalStorage`) every time an app-service fires, so we can
  inspect what happened without needing a live `zeus bridge` connection at
  the exact moment of failure. Read back and displayed on the page.

## Decisions and why

- **Alarm `url` must NOT have a `.js` suffix.** The official `@zos/alarm`
  `set()` doc example shows a `.js`-suffixed URL, but that's wrong/misleading
  — Zepp's own `zeppos-samples` repo uses extensionless URLs matching the
  `app.json` service registration path. Using the `.js` suffix made the OS
  unable to resolve the wake target, so the alarm fired but silently did
  nothing. This was the root cause of the very first "scheduled alarm does
  nothing at all" bug. Fixed by using `'app-service/volume-up'` /
  `'app-service/volume-down'` (no extension) in `schedule.js`.
- **`set()` return value of `0` means failure** — confirmed via the same
  Zepp sample (`id == 0 ? 'failed' : id`). `rescheduleAlarms()` now checks
  both returned ids and returns `false` (surfaced as a toast,
  "Failed to schedule — try again") instead of silently reporting success.
  Previously a failed `set()` call was invisible until an overnight test.
- **App Service execution context is heavily restricted**: 600ms execution
  cap per firing, no `setTimeout`/timers, no `@zos/ui`. This rules out
  "wait a bit and retry" patterns that rely on a timer; any retry has to be
  a tight synchronous loop.
- **Diagnostic logging added instead of trusting return values blindly.**
  Initial instrumentation just stored `setVolume()`'s boolean return. When
  that consistently reported failure for *both* up and down alarms (despite
  up having apparently worked once in production), the verification was
  changed to read back `getVolume()` after each `setVolume()` call, on the
  theory that the boolean might be an unreliable signal in this restricted
  context. That still reported failure, so the diagnostic was expanded
  further (current state, see "Open question" below) to record pre-volume,
  post-volume, the raw boolean return, attempt count, and any thrown
  exception — to stop guessing and just look at what actually happens on
  device.
- **UI layout**: Hour/Minute combined into one row (was two stacked rows
  that clipped against the round bezel). Day-of-week toggles tightened.
  Lead/Mute steppers moved to a compact two-row block on the left half of
  the screen with Save / Test ON / Test OFF on the right half, per explicit
  user request to fit everything without overflow.
- **Scrolling-marquee text bug**: Zepp OS `TEXT` widgets default to a
  scrolling marquee (`text_style` defaults to scrolling, not truncation)
  when content overflows the widget's box. The compact Lead/Mute geometry
  initially didn't override the inherited 24px label text size, so labels
  scrolled in their narrow boxes. Fixed by setting an explicit smaller
  `labelTextSize` for the compact geometry AND defensively adding
  `text_style: text_style.ELLIPSIS` to every stepper label/value widget in
  `buildStepper()`, so any future sizing mistake truncates instead of
  scrolling.
- **Decided against publishing to the Zepp App Store.** User explicitly
  deprioritized this ("don't have time for this") — this is a personal-use
  tool, not a distributed product. Don't suggest publishing again unless
  asked.

## Known environment friction (not a code bug)

`zeus bridge`'s connection to the phone (Zepp app, iOS) drops silently and
often; `connect` then reports "No connectable online App or Simulator" and
`install` stalls forever at "getting package...". Recovery pattern: ask the
user to reopen the developer-mode bridge screen on the phone, retry
`connect`; if that still fails, fully restart the bridge process
(`exit` then `zeus bridge` then `connect`). Confirm same WiFi network.

## Open question (as of last build)

Real-world symptom: after Save + a scheduled firing, the watch did not mute
after the down-alarm (stayed at volume 100 for hours). Diagnostics so far
both with a raw-boolean check and a `getVolume()` read-back check report
failure (`!FAIL`) for the app-service-triggered `setVolume()` call, while
the same call from the page context (Test ON/OFF buttons) works reliably.
No Zepp documentation found that explicitly restricts volume control in the
App Service execution context — `@zos/media` audio playback APIs are listed
as available there. Current build logs pre-volume, post-volume, raw return
value, attempt count, and any thrown exception on every firing
(`app-service/volume-up.js`, `app-service/volume-down.js`,
`utils/fireLog.js`), surfaced on the page as two lines:
`Up: <day> <hh:mm> <pre>-><post> ret=<bool> x<attempts> [ERR:...] [!FAIL]`.
Waiting on real data from the next firing to know whether this is a true
API limitation in this context (would need an alternative mitigation, e.g.
a different volume-control approach or moving the mute window) or something
fixable (e.g. an exception being swallowed, or the player object needing
some other setup before `setVolume` takes effect).
