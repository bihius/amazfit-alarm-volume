import { Time } from '@zos/sensor'
import { set, cancel, REPEAT_WEEK, WEEK_MON, WEEK_TUE, WEEK_WED, WEEK_THU, WEEK_FRI, WEEK_SAT, WEEK_SUN } from '@zos/alarm'
import { LocalStorage } from '@zos/storage'

const STORAGE_KEY = 'alarm-volume-config'

// index 0 = Monday ... 6 = Sunday, matching Time#getDay() (1 = Monday ... 7 = Sunday)
const WEEK_BITS = [WEEK_MON, WEEK_TUE, WEEK_WED, WEEK_THU, WEEK_FRI, WEEK_SAT, WEEK_SUN]

const storage = new LocalStorage()

export function loadConfig() {
  return storage.getItem(STORAGE_KEY, {
    hour: 7,
    minute: 0,
    days: [true, true, true, true, true, true, true],
    lead: 30,
    mute: 5,
    upAlarmId: 0,
    downAlarmId: 0,
    upNext: null,
    downNext: null
  })
}

export function saveConfig(cfg) {
  storage.setItem(STORAGE_KEY, cfg)
}

// Returns the first occurrence of hour:minute on an enabled day that is strictly after minSec.
// Returns { sec, dayIndex } (0 = Monday ... 6 = Sunday) or null if no day is enabled.
function nextOccurrence(hour, minute, days, minSec) {
  const time = new Time()
  const nowSec = Math.floor(time.getTime() / 1000)
  if (minSec === undefined) minSec = nowSec
  const secondsSinceMidnight = time.getHours() * 3600 + time.getMinutes() * 60 + time.getSeconds()
  const todayMidnightSec = nowSec - secondsSinceMidnight
  const targetSecondsOfDay = hour * 3600 + minute * 60

  let candidateSec = todayMidnightSec + targetSecondsOfDay
  let dayIndex = time.getDay() - 1 // 0 = Monday ... 6 = Sunday

  if (candidateSec <= minSec) {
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

  try {
    if (oldUpAlarmId) cancel(oldUpAlarmId)
  } catch (e) {}
  try {
    if (oldDownAlarmId) cancel(oldDownAlarmId)
  } catch (e) {}

  const occ = nextOccurrence(cfg.hour, cfg.minute, cfg.days)
  if (occ === null) {
    saveConfig(cfg)
    return false
  }

  const minutesOfDay = cfg.hour * 60 + cfg.minute
  const upCrossesBack = minutesOfDay < cfg.lead
  const downCrossesForward = minutesOfDay + cfg.mute >= 24 * 60

  const upDayIndex = (occ.dayIndex + (upCrossesBack ? -1 : 0) + 7) % 7
  const downDayIndex = (occ.dayIndex + (downCrossesForward ? 1 : 0)) % 7
  const upTime = wrapMinutes(minutesOfDay - cfg.lead)
  const downTime = wrapMinutes(minutesOfDay + cfg.mute)

  const upMask = weekMask(upCrossesBack ? shiftDays(cfg.days, -1) : cfg.days)
  const downMask = weekMask(downCrossesForward ? shiftDays(cfg.days, 1) : cfg.days)

  const upAlarmId = set({
    url: 'app-service/volume-up',
    time: occ.sec - cfg.lead * 60,
    repeat_type: REPEAT_WEEK,
    week_days: upMask,
    store: true
  })

  const downAlarmId = set({
    url: 'app-service/volume-down',
    time: occ.sec + cfg.mute * 60,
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
  cfg.upNext = describeNext(upDayIndex, upTime.hour, upTime.minute)
  cfg.downNext = describeNext(downDayIndex, downTime.hour, downTime.minute)
  saveConfig(cfg)
  return true
}
