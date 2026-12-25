import { create, id } from '@zos/media'

const LADDER = [0, 1, 3, 5, 10, 20]

AppService({
  onInit() {
    try {
      const player = create(id.PLAYER)
      for (let i = 0; i < LADDER.length; i++) {
        player.setVolume(LADDER[i])
        if (player.getVolume() === LADDER[i]) break
      }
    } catch (e) {}
  },
  onDestroy() {}
})
