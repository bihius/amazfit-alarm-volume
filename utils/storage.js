import { LocalStorage } from '@zos/storage'

// ONE LocalStorage instance for the whole app context.
//
// Per the Zepp OS docs, a LocalStorage instance "maintains loaded data in memory
// to optimize repeated access patterns by minimizing file I/O operations" — i.e.
// each instance caches the *entire* key-value file and a setItem() flushes that
// whole cached snapshot back to disk.
//
// Two instances over the same file therefore silently clobber each other:
// instance A writes the config, then instance B (whose snapshot predates that
// write) touches an unrelated key and flushes its stale copy, reverting A's
// write. That is exactly what used to happen on Save — saveConfig() wrote the
// new hour, then clearFire() flushed the fire-log instance's stale snapshot and
// restored the old hour and a null upNext/downNext.
//
// Never call `new LocalStorage()` anywhere else — import this instead.
export const storage = new LocalStorage()
