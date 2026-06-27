import { create, id } from '@zos/media'
import { recordFire } from '../utils/fireLog'

AppService({
  onInit() {
    const player = create(id.PLAYER)
    const pre = player.getVolume()
    let ret = false
    let attempts = 0
    let err = null
    try {
      for (let i = 0; i < 3; i++) {
        attempts++
        ret = player.setVolume(100)
        if (player.getVolume() === 100) break
      }
    } catch (e) {
      err = '' + (e && e.message ? e.message : e)
    }
    const post = player.getVolume()
    recordFire('last-up-fire', { pre, post, ret: !!ret, attempts, err, ok: post === 100 })
  },
  onDestroy() {}
})
