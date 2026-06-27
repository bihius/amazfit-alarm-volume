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
        ret = player.setVolume(0)
        if (player.getVolume() === 0) break
      }
    } catch (e) {
      err = '' + (e && e.message ? e.message : e)
    }
    const post = player.getVolume()
    recordFire('last-down-fire', { pre, post, ret: !!ret, attempts, err, ok: post === 0 })
  },
  onDestroy() {}
})
