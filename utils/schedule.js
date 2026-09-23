import { Time } from '@zos/sensor'
import { set, cancel, getAllAlarms, REPEAT_WEEK, WEEK_MON, WEEK_TUE, WEEK_WED, WEEK_THU, WEEK_FRI, WEEK_SAT, WEEK_SUN } from '@zos/alarm'
import { storage } from './storage'

const STORAGE_KEY = 'alarm-volume-config'

// index 0 = Monday ... 6 = Sunday, matching Time#getDay() (1 = Monday ... 7 = Sunday)
const WEEK_BITS = [WEEK_MON, WEEK_TUE, WEEK_WED, WEEK_THU, WEEK_FRI, WEEK_SAT, WEEK_SUN]

export function loadConfig() {
  return storage.getItem(STORAGE_KEY, {
    hour: 6,
    minute: 0,
    days: [true, true, true, true, true, true, true],
    lead: 60,
    mute: 30,
    upAlarmId: 0,
    downAlarmId: 0,
    upNext: null,
    downNext: null
  })
}

export function saveConfig(cfg) {
  storage.setItem(STORAGE_KEY, cfg)
}

// Returns the first occurrence of hour:minute on an enabled day that is strictly in the future.
// Returns { sec, dayIndex } (0 = Monday ... 6 = Sunday) or null if no day is enabled.
function nextOccurrence(hour, minute, days) {
  const time = new Time()
  const nowSec = Math.floor(time.getTime() / 1000)
  const secondsSinceMidnight = time.getHours() * 3600 + time.getMinutes() * 60 + time.getSeconds()
  const todayMidnightSec = nowSec - secondsSinceMidnight
  const targetSecondsOfDay = hour * 3600 + minute * 60

  let candidateSec = todayMidnightSec + targetSecondsOfDay
  let dayIndex = time.getDay() - 1 // 0 = Monday ... 6 = Sunday

  if (candidateSec <= nowSec) {
    candidateSec += 86400
    dayIndex = (dayIndex + 1) % 7
  }

  for (let i = 0; i < 7; i++) {
    if (days[dayIndex]) return { sec: candidateSec, dayIndex }
    candidateSec += 86400
    dayIndex = (dayIndex + 1) % 7
  }

  return null // no day selected
}

function weekMask(days) {
  let mask = 0
  for (let i = 0; i < 7; i++) {
    if (days[i]) mask |= WEEK_BITS[i]
  }
  return mask
}

// shift = -1 means "this day's alarm actually belongs to the previous day" (time rolled back past midnight)
// shift = +1 means "this day's alarm actually belongs to the next day" (time rolled forward past midnight)
function shiftDays(days, shift) {
  const r = new Array(7)
  for (let i = 0; i < 7; i++) {
    r[(i + shift + 7) % 7] = days[i]
  }
  return r
}

const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function wrapMinutes(totalMinutes) {
  const hour = Math.floor(((totalMinutes % 1440) + 1440) % 1440 / 60)
  const minute = ((totalMinutes % 1440) + 1440) % 1440 % 60
  return { hour, minute }
}

function describeNext(dayIndex, hour, minute) {
  return DAY_ABBR[dayIndex] + ' ' + (hour < 10 ? '0' : '') + hour + ':' + (minute < 10 ? '0' : '') + minute
}

export function rescheduleAlarms(cfg) {
  const oldUpAlarmId = cfg.upAlarmId
  const oldDownAlarmId = cfg.downAlarmId
  cfg.upAlarmId = 0
  cfg.downAlarmId = 0
  cfg.upNext = null
  cfg.downNext = null

  // Cancel EVERY alarm this app ever scheduled, not just the two ids we happen to
  // remember. store:true + REPEAT_WEEK alarms survive reinstalls and config edits;
  // after a reinstall LocalStorage is wiped so the remembered ids are 0, leaving the
  // real OS alarms orphaned — they keep firing weekly at stale times forever and can
  // never be cancelled by id again. getAllAlarms() returns this app's live alarm ids,
  // so cancelling all of them clears those orphans on every Save.
  try {
    const all = getAllAlarms()
    if (all && all.length) {
      for (let i = 0; i < all.length; i++) {
        try { cancel(all[i]) } catch (e) {}
      }
    }
  } catch (e) {}

  // Belt-and-suspenders: also cancel the last-known ids in case getAllAlarms() is
  // unavailable or returns nothing on some firmware.
  try {
    if (oldUpAlarmId) cancel(oldUpAlarmId)
  } catch (e) {}
  try {
    if (oldDownAlarmId) cancel(oldDownAlarmId)
  } catch (e) {}

  const minutesOfDay = cfg.hour * 60 + cfg.minute
  const upCrossesBack = minutesOfDay < cfg.lead
  const downCrossesForward = minutesOfDay + cfg.mute >= 24 * 60

  const upDays = upCrossesBack ? shiftDays(cfg.days, -1) : cfg.days
  const downDays = downCrossesForward ? shiftDays(cfg.days, 1) : cfg.days

  const upTime = wrapMinutes(minutesOfDay - cfg.lead)
  const downTime = wrapMinutes(minutesOfDay + cfg.mute)

  const upOcc = nextOccurrence(upTime.hour, upTime.minute, upDays)
  const downOcc = nextOccurrence(downTime.hour, downTime.minute, downDays)

  if (!upOcc || !downOcc) {
    saveConfig(cfg)
    return false
  }

  const upMask = weekMask(upDays)
  const downMask = weekMask(downDays)

  // Schedule using a *future* occurrence for the nudge itself (computed on the
  // appropriately shifted day mask). This guarantees the seed `time` passed to
  // set() is always after "now", avoiding any reliance on "slightly past seed"
  // behavior for REPEAT_WEEK. The previous approach (derive from main occ then +/-)
  // could produce past seeds when saving inside the lead window, which in edge
  // cases around week rollover (incl. Monday) could lead to unexpected anchoring
  // or skipped days for the nudge.
  const upAlarmId = set({
    url: 'app-service/volume-up',
    time: upOcc.sec,
    repeat_type: REPEAT_WEEK,
    week_days: upMask,
    store: true
  })

  const downAlarmId = set({
    url: 'app-service/volume-down',
    time: downOcc.sec,
    repeat_type: REPEAT_WEEK,
    week_days: downMask,
    store: true
  })

  if (!upAlarmId || !downAlarmId) {
    if (upAlarmId) cancel(upAlarmId)
    if (downAlarmId) cancel(downAlarmId)
    cfg.upAlarmId = 0
    cfg.downAlarmId = 0
    saveConfig(cfg)
    return false
  }

  cfg.upAlarmId = upAlarmId
  cfg.downAlarmId = downAlarmId
  cfg.upNext = describeNext(upOcc.dayIndex, upTime.hour, upTime.minute)
  cfg.downNext = describeNext(downOcc.dayIndex, downTime.hour, downTime.minute)
  saveConfig(cfg)
  return true
}
