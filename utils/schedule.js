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
    downAlarmId: 0
  })
}

export function saveConfig(cfg) {
  storage.setItem(STORAGE_KEY, cfg)
}

function nextOccurrenceSec(hour, minute, days) {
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
    if (days[dayIndex]) return candidateSec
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

export function rescheduleAlarms(cfg) {
  if (cfg.upAlarmId) cancel(cfg.upAlarmId)
  if (cfg.downAlarmId) cancel(cfg.downAlarmId)

  const alarmSec = nextOccurrenceSec(cfg.hour, cfg.minute, cfg.days)
  if (alarmSec === null) {
    cfg.upAlarmId = 0
    cfg.downAlarmId = 0
    saveConfig(cfg)
    return false
  }

  const mask = weekMask(cfg.days)

  const upAlarmId = set({
    url: 'app-service/volume-up',
    time: alarmSec - cfg.lead * 60,
    repeat_type: REPEAT_WEEK,
    week_days: mask,
    store: true
  })

  const downAlarmId = set({
    url: 'app-service/volume-down',
    time: alarmSec + cfg.mute * 60,
    repeat_type: REPEAT_WEEK,
    week_days: mask,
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
  saveConfig(cfg)
  return true
}
