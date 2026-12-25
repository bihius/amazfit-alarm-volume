import { create, id } from '@zos/media'

AppService({
  onInit() {
    try {
      const player = create(id.PLAYER)
      for (let i = 0; i < 3; i++) {
        player.setVolume(100)
        if (player.getVolume() === 100) break
      }
    } catch (e) {}
  },
  onDestroy() {}
})
