import { Time } from '@zos/sensor'
import { LocalStorage } from '@zos/storage'

const storage = new LocalStorage()

export function recordFire(key, info) {
  const t = new Time()
  storage.setItem(key, Object.assign({ hour: t.getHours(), minute: t.getMinutes(), day: t.getDay() }, info))
}

export function readFire(key) {
  return storage.getItem(key, null)
}
