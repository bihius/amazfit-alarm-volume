import { Time } from '@zos/sensor'
import { LocalStorage } from '@zos/storage'

const storage = new LocalStorage()

export function recordFire(key, info) {
  const t = new Time()
  storage.setItem(key, { hour: t.getHours(), minute: t.getMinutes(), day: t.getDay(), ...info })
}

export function readFire(key) {
  return storage.getItem(key, null)
}

export function clearFire(key) {
  storage.setItem(key, null)
}
