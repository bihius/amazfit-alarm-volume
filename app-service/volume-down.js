import { create, id } from '@zos/media'
import { recordFire } from '../utils/fireLog'

AppService({
  onInit() {
    let pre = null
    let post = null
    let ret = false
    let attempts = 0
    let err = null
    try {
      const player = create(id.PLAYER)
      pre = player.getVolume()
      for (let i = 0; i < 3; i++) {
        attempts++
        ret = player.setVolume(0)
        post = player.getVolume()
        if (post === 0) break
      }
    } catch (e) {
      err = '' + (e && e.message ? e.message : e)
    }
    recordFire('last-down-fire', { pre, post, ret: !!ret, attempts, err, ok: post === 0 })
  },
  onDestroy() {}
})
