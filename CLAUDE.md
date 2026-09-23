# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Zepp OS mini-app ("Alarm Volume") for the Amazfit GTR 4. It raises system
volume to 100 shortly before the *native* alarm fires and mutes it back down
shortly after, to cover the native alarm's sleep-phase early-wake window. It
never touches the native alarm itself — it only schedules two extra `@zos/alarm`
wake-ups ("volume nudges") around the user's configured time. This is a
personal-use tool; publishing to the Zepp App Store has been explicitly
deprioritized — don't suggest it.

Read `NOTES.md` before making changes — it's a decision log of every bug found
and fixed so far (several were subtle and got reverted once before being fixed
correctly). Treat it as required context, not optional background: the
midnight-crossing mask fix, the reverted "bump loop" regression, and the
orphaned-alarm cancellation fix all encode real production incidents on
device. Append new entries to it the same way when you land a nontrivial fix
or design decision.

## Build / dev / deploy

This is a Zepp OS mini-app built and deployed with the `zeus` CLI (not present
in this repo's own dependencies — it's a globally installed dev tool). There
is no npm build/test script wired up (`npm test` is the CRA placeholder, not
real). Typical flow:

- `zeus dev` — local dev/build
- `zeus bridge` then `connect` — connect to the Zepp app on a phone over the
  same WiFi network for on-device testing/install
- `zeus build` — produces the `.zab` package under `dist/`

**Known environment friction**: the `zeus bridge` connection to the phone
drops silently and often; `connect` then reports "No connectable online App or
Simulator" and `install` stalls at "getting package...". Recovery: reopen the
developer-mode bridge screen on the phone and retry `connect`; if that still
fails, fully restart the bridge process (`exit`, then `zeus bridge`, then
`connect` again).

There is no unit test suite. Verification happens on-device via the fire-log
diagnostics described below, plus manual reasoning about `zeus bridge`
console output — there's no simulator substitute for the alarm-scheduling
behavior since it depends on the real OS alarm scheduler.

## Architecture

- `page/index.js` — the settings UI: hour/minute steppers, day-of-week toggle
  row, lead time (minutes before alarm to raise volume) and mute time
  (minutes after alarm to mute) steppers, Save button, and Test ON/OFF buttons
  that directly poke system volume from the page context (via `@zos/media`)
  for manual sanity-checking without waiting for a real alarm.
- `utils/schedule.js` — the scheduling core. `rescheduleAlarms(cfg)` first
  cancels all prior alarms owned by the app (via `getAllAlarms()`), then for the
  up- and down-nudges independently:
  - builds the correct (possibly shifted) day mask for that nudge,
  - computes its wrapped target time-of-day,
  - calls `nextOccurrence(...)` on that nudge-specific time+mask to get a
    guaranteed-future occurrence,
  - schedules the `@zos/alarm` (REPEAT_WEEK + appropriate week_days mask) using
    that future sec directly as the seed `time`.
  This guarantees future seeds and keeps display ("Next: ...") in sync with what
  is actually scheduled. Also persists the human-readable next strings.
  See NOTES.md for the Monday/seed-time motivation behind the direct-nudge approach.
- `app-service/volume-up.js`, `app-service/volume-down.js` — tiny
  `AppService` handlers launched by the OS alarm scheduler in "Single
  Execution" mode. Each sets system volume via `@zos/media` and logs a
  diagnostic record via `utils/fireLog.js`. These run in a heavily restricted
  execution context (see Constraints below).
- `utils/fireLog.js` — persists a small diagnostic record via `@zos/storage`
  `LocalStorage` every time an app-service fires (pre/post volume, attempts,
  errors), so failures can be inspected without a live `zeus bridge`
  connection at the exact moment of failure. Read back and displayed on the
  page as `Up: ...` / `Down: ...` lines, cleared on Save so stale readouts
  from before a reschedule are never mistaken for a fresh result.

## Hard-won constraints (don't relitigate these)

- **Alarm `url` must NOT have a `.js` suffix** — use `'app-service/volume-up'`,
  not `'app-service/volume-up.js'`, matching the `app.json` service
  registration path. The Zepp docs' own example is misleading here.
- **`set()` returns `0` on failure**, not an exception. Always check the
  returned id.
- **App Service execution has a ~600ms cap per firing, no
  `setTimeout`/timers, no `@zos/ui`.** No "wait and retry" patterns — any
  retry must be a tight synchronous loop (see the mute ladder in
  `volume-down.js`).
- **`setVolume(0)` from an app-service is unreliable** — it can return
  `false`/no-op even though `setVolume(100)` from the same context works.
  `volume-down.js` handles this with an ascending "mute ladder"
  (`[0, 1, 3, 5, 10, 20]`), stopping at the first level that actually sticks
  (verified via `getVolume()` readback) rather than assuming 0 is reachable.
- **`store: true` + `REPEAT_WEEK` alarms survive app reinstalls.** A reinstall
  wipes `LocalStorage` (so remembered alarm ids reset to 0) but the OS-level
  alarms keep firing weekly, orphaned and uncancellable by the old id. Always
  cancel via `getAllAlarms()` (enumerate and cancel everything this app owns)
  before scheduling new ones, not just the last-remembered ids — kept as a
  fallback only.
- **`Time#getDay()` is 1=Monday...7=Sunday**, not JS's 0=Sunday convention.
  `days[]` arrays throughout the codebase are 0-indexed Monday-first
  (`0=Mon...6=Sun`) — mind the off-by-one when converting between the two.
- **A "seed time slightly in the past" for a `REPEAT_WEEK` alarm is not a
  bug** — the OS just fires it on the next matching weekday. Don't add bump
  loops to push the seed forward; that was tried and reverted because it
  silently rescheduled alarms to the wrong day.
