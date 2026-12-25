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

## Resolved: switched nudge scheduling to compute next occurrence directly on (shifted) up/down day masks + future seed times

User report (2026-07): "mam wrażenie, jakby w poniedziałek to nie działało" — volume nudges appeared not to fire / behave correctly on Mondays.

Root cause analysis: the original `rescheduleAlarms` computed *one* `nextOccurrence()` for the main alarm time on the raw `cfg.days`, then derived up/down by `occ.sec +/- offset` and manually adjusting `upDayIndex`/`upMask` via `shiftDays`. When the computed up (or down) seed timestamp ended up before "now" (save inside the lead window, or after an early alarm's up window), a past seed was passed to `@zos/alarm.set(..., REPEAT_WEEK, week_days)`. Per earlier hard-won experience, past seeds are "not a bug" in theory, but in practice around week boundaries and when the mask contains multiple days this could cause the scheduler to anchor on a different weekday than the logical one derived for display (or skip the intended instance for that week).

Monday (array index 0, following Sunday rollover) was the most visible victim of any such anchoring/rollover discrepancy, plus the fact that cross-midnight ups for very early Monday alarms are *supposed* to fire on Sunday.

Change:
- After determining `upCrossesBack` / `downCrossesForward`, build the *correct day mask for that nudge* (`upDays` / `downDays` via `shiftDays` when needed).
- Compute `upTime`/`downTime` (wrapped h:m).
- Call `nextOccurrence(upH, upM, upDays)` (and same for down) — this reuses the existing robust "find first strictly future matching day" logic, now on the nudge-specific days.
- Use the *returned future `occ.sec`* directly as the `time:` for `set()`.
- Use the *returned `occ.dayIndex`* for the persisted `upNext`/`downNext` strings (so display matches what was actually scheduled).
- Result: the seed passed to the OS alarm is *always* a future timestamp on a weekday that is present in the mask we supply. No more manual `occ.sec +/-`, no more intentionally-past seeds.

Benefits:
- "Next: up ..." now always reflects an actually upcoming (at Save time) firing of the service.
- Eliminates a class of "it was supposed to be Monday but the nudge went to Tuesday / next week" surprises.
- Cross-midnight and week-rollover cases (Sunday→Monday) are now handled uniformly by the same search loop instead of ad-hoc +/- on a main-occ base.
- Still no "bump the main alarm day" — we never advance a main day; we simply ask for the next *nudge* on its own calendar.

The old main-occ + offset path is removed. The `nextOccurrence` helper, `shiftDays`, `weekMask` etc. remain unchanged and are now used more directly for what they schedule.

This is a nontrivial scheduling change — re-test thoroughly on device (especially Monday alarms, early alarms that cross midnight, and saves performed inside the lead window). Append any new on-device observations here.

## Resolved: settings never persisted — two `LocalStorage` instances clobbering each other

User report (2026-08): "zmieniłem z 6 na 7, kliknąłem Save, wyszedłem z aplikacji,
wszedłem z powrotem — godzina znowu 6, a linia `Next:` jest pusta." Also, separately,
"nie pamiętam, żeby ten budzik dzwonił."

**Root cause.** The Zepp OS `LocalStorage` reference states the class "maintains loaded
data in memory to optimize repeated access patterns by minimizing file I/O operations."
Each instance therefore caches the *entire* key-value file, and every `setItem()` flushes
that whole cached snapshot back to disk. The app created **two** instances over the same
file — one at module scope in `utils/schedule.js`, one in `utils/fireLog.js` — so they
silently overwrote each other's writes:

1. Page `build()` — both instances load and cache the file: `{ config: { hour: 6, ... } }`.
2. User sets hour 7, taps Save.
3. `rescheduleAlarms()` → `saveConfig()` → the **schedule** instance writes `hour: 7`,
   `upNext: "..."`, and the fresh alarm ids. The file on disk is now correct.
4. `clearFire('last-up-fire')` → the **fireLog** instance sets one key in its *stale*
   snapshot and flushes the whole thing → the file reverts to `hour: 6`, `upNext: null`,
   `upAlarmId: 0`. Same again for `last-down-fire`.
5. Reopen → hour 6, `Next: --`.

This is also almost certainly the "the alarm doesn't ring" report, one step removed: the
alarms scheduled at Save time used the correct in-memory `cfg` (07:00), but the *persisted*
config drifted back to 06:00, so the **next** Save rescheduled the nudges to 05:00/06:30 —
and a 06:30 down-nudge mutes the watch half an hour before a real 07:00 native alarm.
Worth keeping in mind generally: the down-nudge silences the device, so a mismatch between
the hour configured here and the actual native alarm hour doesn't just fail to help, it
actively kills the alarm.

It also retroactively explains a lot of the confusion recorded above (the "stale fire log
readouts", the ids that kept coming back as 0 after a Save, the sense that scheduling was
non-deterministic). Those were symptoms of this clobber, not independent bugs.

**Fixes:**

- **`utils/storage.js` (new)** — exports one shared `storage = new LocalStorage()` for the
  whole app context. `schedule.js` and `fireLog.js` both import it. **Never call
  `new LocalStorage()` anywhere else**; a second instance reintroduces this bug exactly.
  Note this cannot be fixed *across* contexts: an app-service runs in its own process with
  its own instance, so a page held open while a nudge fires can still flush over the
  freshly written fire record. Harmless today (Save clears the fire log anyway), but don't
  build cross-context read-modify-write on `LocalStorage`.
- **`page/index.js`** — `save()` now calls `saveConfig(this.cfg)` itself, up front, before
  touching `@zos/alarm`. Persistence used to be a side effect of `rescheduleAlarms()`
  succeeding, so anything that threw inside it discarded the user's settings entirely.
  Scheduling failure now degrades to "alarms not scheduled", never "your settings are gone".
  `clearFire()` moved *before* `rescheduleAlarms()` so the reschedule's own `saveConfig()`
  stays the last write of the flow, and the `Next:` line is refreshed on every path.
- **`app-service/volume-down.js`** — success is now `achieved !== null` (the ladder reached
  a level that stuck) instead of `post < pre`, which reported `!FAIL` whenever the volume
  was already at or below the lowest reachable level even though the mute had worked.
- **`utils/schedule.js`** — dropped the dead `minSec` parameter of `nextOccurrence()`; it
  was a leftover of the reverted bump loop and was never passed by any caller.

Verified: `zeus build` succeeds. Everything else needs on-device confirmation — the first
thing to check is simply Save → exit → reopen, which should now show the saved hour and a
populated `Next:` line.

## UI redesign + debug removal (feat/new-ui-no-debug)

User request: "całkowicie nowy interfejs — łatwiej klikać i szybciej wybierać godzinę" + "wywalić całkowicie dane do debugowania".

Changes:
- **`page/index.js`** — full rewrite. Old UI had tiny 36px +/- steppers crammed into one row with hour+minute side by side, plus Lead/Mute/Test/Save all competing for space. New UI uses stacked full-width rows with 80px-wide, 60px-tall +/- buttons (was 36px). Minute steps by 5 (was 1) for faster selection. Removed: Volume readout, Next readout, Up/Down fire-log lines, Test ON/OFF buttons, volume polling timer, media player instance. Save button is now full-width 240px.
- **`utils/fireLog.js`** — deleted entirely.
- **`app-service/volume-up.js`** — removed `recordFire()` call and all diagnostic variable tracking. Just sets volume to 100 with 3 retries.
- **`app-service/volume-down.js`** — removed `recordFire()` call and ladder/achieved tracking. Keeps the mute ladder logic (it's load-bearing for firms that reject setVolume(0)) but no longer records diagnostics.
- **`utils/schedule.js`** — removed `upNext`/`downNext` from config defaults, removed `describeNext()` and `DAY_ABBR`, removed all `cfg.upNext`/`cfg.downNext` assignments. These were only used for the "Next:" debug display.
- **`utils/storage.js`** — updated comment (removed fireLog-specific clobbering example, kept the core "one instance only" warning).
