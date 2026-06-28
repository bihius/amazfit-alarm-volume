import { create, id } from '@zos/media'
import { recordFire } from '../utils/fireLog'

const LADDER = [0, 1, 3, 5, 10, 20]

AppService({
  onInit() {
    let pre = null
    let post = null
    let achieved = null
    let ladder = ''
    let err = null
    try {
      const player = create(id.PLAYER)
      pre = player.getVolume()
      post = pre
      for (let i = 0; i < LADDER.length; i++) {
        const target = LADDER[i]
        player.setVolume(target)
        post = player.getVolume()
        const stuck = post === target
        ladder += (i > 0 ? ' ' : '') + target + (stuck ? '+' : '-')
        if (stuck) {
          achieved = target
          break
        }
      }
    } catch (e) {
      err = '' + (e && e.message ? e.message : e)
    }
    recordFire('last-down-fire', { pre, post, achieved, ladder, err, ok: post < pre })
  },
  onDestroy() {}
})
