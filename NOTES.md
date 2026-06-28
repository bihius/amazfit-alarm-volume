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

## Bug-review fixes (code review pass)

A self-review of `utils/schedule.js`, `app-service/volume-*.js`, and
`page/index.js` surfaced several latent bugs, fixed as follows:

- **Midnight-crossing week-day mask was wrong.** `rescheduleAlarms()` used
  the main alarm's day mask for both the up- and down-alarms. If
  `alarmTime - lead` rolls back past midnight (e.g. Monday 00:05 alarm with
  a 10-minute lead → up-alarm at Sunday 23:55), the up-alarm needs Sunday in
  its mask, not Monday — otherwise it's scheduled for a day that's never
  enabled and simply never fires. Same issue in the forward direction for
  the down-alarm when `alarmTime + mute` rolls past midnight. Fixed by
  computing `upMask`/`downMask` independently, shifting the day mask by ±1
  day with a new `shiftDays()` helper when the respective time crosses
  midnight.
- **Up-alarm could be scheduled in the past — fix attempted, then reverted
  as a regression.** `nextOccurrenceSec()` only guaranteed the *main* alarm
  time was in the future, not `alarmTime - lead` — saving at 06:58 for a
  07:00 alarm with a 5-minute lead would schedule the up-alarm at 06:55,
  already past. The first fix generalized `nextOccurrenceSec()` to accept a
  `minSec` lower bound and looped in `rescheduleAlarms()` to bump to the
  next enabled day until `alarmSec - lead*60` was in the future. **This
  broke real-world scheduling**: since the up/down alarms already repeat
  weekly via `REPEAT_WEEK` + `week_days`, a seed time slightly in the past
  is harmless (the OS just fires it on the next matching weekday) — but the
  bump loop instead advanced the seed to the *next calendar day*, silently
  rescheduling (and displaying) the up-alarm for tomorrow instead of today,
  so it never fired when expected. Confirmed via `git show` against the
  last known-working commit, and the user explicitly reported "setting
  volume up was working before my critical bugs findings." **Reverted**:
  `rescheduleAlarms()` now seeds from a single `nextOccurrence()` call with
  no bump loop, matching the original working behavior, while keeping the
  separate up/down masks from the midnight-crossing fix above. Lesson: for
  a `REPEAT_WEEK` alarm, "seed time in the past" is not actually a bug —
  don't try to fix it.
- **`cancel()` failures could leave stale alarm IDs or skip cancellation
  entirely.** If `cancel(oldUpAlarmId)` threw (e.g. a stale ID from a prior
  install), the exception propagated out of `rescheduleAlarms()`, and a
  failure on the up-alarm's cancel meant the down-alarm's cancel never ran
  either. Fixed by zeroing `cfg.upAlarmId`/`downAlarmId` up front and
  wrapping each `cancel()` call in its own try/catch.
- **App-service crashed silently if `create(id.PLAYER)` or the first
  `getVolume()` call threw**, since they were outside the try/catch that
  wrapped the retry loop — meaning the one scenario most worth diagnosing
  (the player object itself failing in the restricted App Service context)
  produced zero diagnostic output. Fixed by moving `create()` and the
  initial `getVolume()` inside the try block in both
  `app-service/volume-up.js` and `volume-down.js`.
- **`save()` had no error handling** — if `rescheduleAlarms()` threw, the
  page just crashed with no toast, leaving the user unsure whether
  anything saved. Fixed by wrapping the call in try/catch and showing a
  `"Save error: ..."` toast on exception.
- **A new media player was created every 2 seconds** (`refreshVolume()`'s
  `setInterval`) and on every Test ON/OFF tap, via `create(id.PLAYER)`,
  instead of reusing one instance — wasteful on a resource-constrained
  watch. Fixed by creating `this.player` once in `build()` and reusing it
  everywhere in the page.
- **Checked, not a bug: `Time.getDay()` convention.** Confirmed via Zepp's
  docs that `getDay()` returns 1=Monday...7=Sunday (not JS's 0=Sunday
  convention), matching what `schedule.js` and `page/index.js` already
  assumed. No change needed.

## Scheduling visibility: the "Next:" readout

`rescheduleAlarms()` now also computes and persists `cfg.upNext`/`cfg.downNext`
(human-readable `"<Day> HH:MM"` strings, e.g. `"Sun 09:04"`) for the actual
computed up/down alarm day+time, derived from the same `occ`/mask logic used
for `set()` — not from re-deriving it separately, so the display can never
drift from what was actually scheduled. `page/index.js` shows this as a
`Next: up ... / down ...` line, refreshed on every Save. This was essential
for diagnosing the bump-loop regression above: it directly showed the
up-alarm being computed for the wrong day, instead of having to wait for a
silent non-firing to be the only symptom.

## Known environment friction (not a code bug)

`zeus bridge`'s connection to the phone (Zepp app, iOS) drops silently and
often; `connect` then reports "No connectable online App or Simulator" and
`install` stalls forever at "getting package...". Recovery pattern: ask the
user to reopen the developer-mode bridge screen on the phone, retry
`connect`; if that still fails, fully restart the bridge process
(`exit` then `zeus bridge` then `connect`). Confirm same WiFi network.

## Resolved: mute fails because `setVolume(0)` is rejected from the app-service

Decisive on-device data (Saturday firing, before any further changes):

```
up   sat 11:20   0 -> 100   ret=true   x1
down sat 12:50   100 -> 100 ret=false  x3  !FAIL
```

This pins the problem down precisely: the alarm-launched app-service **can** raise volume
(`setVolume(100)` succeeds first try) but **cannot** set it to exactly 0 — `setVolume(0)` returns
`false` and has no effect, even after 3 retries. The earlier "both up and down fail" / "nothing
fires at all" reports turned out to be two different things tangled together: (a) the bump-loop
regression (see above, now reverted) intermittently broke the up-leg's day, and (b) **stale fire
log readouts** were repeatedly mistaken for fresh failures — the `Up:`/`Down:` lines only update
when an app-service actually fires, so after a reinstall (which wipes scheduled alarms) the lines
silently keep showing the last real firing, looking exactly like "it ran today and failed."

Two fixes landed together:

- **Ascending mute ladder** (`app-service/volume-down.js`): instead of retrying `setVolume(0)`
  three times, try targets `[0, 1, 3, 5, 10, 20]` in order, stop at the first one that actually
  sticks (read back via `getVolume()`), and record the full `ladder` string (e.g. `"0- 1+"`)
  plus `achieved` (the level that worked). This simultaneously diagnoses *and* mutes to the best
  reachable level in a single firing — no more guessing. `volume-up.js` is untouched; it already
  works.
- **Stale-readout fix** (`page/index.js`, `utils/fireLog.js`): added `clearFire(key)`, called for
  both `last-up-fire`/`last-down-fire` right after a successful Save. The `Up:`/`Down:` lines now
  read `--` immediately after Save and only repopulate when an alarm genuinely fires — so "did it
  fire today?" is unambiguous at a glance instead of requiring the reader to mentally diff
  timestamps against "what did I expect today."

Next step once the ladder result comes in: if a non-zero floor works (e.g. `1` or `~10`), simplify
`volume-down.js` to set that single level permanently instead of laddering every time, and surface
it in the UI as the effective mute level. If nothing downward sticks at all, muting via this API
is infeasible from the app-service and the auto-mute feature needs a different approach or to be
dropped — to be decided with the user, not assumed.
