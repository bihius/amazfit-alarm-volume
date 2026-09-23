import { createWidget, widget, align, prop, showToast, text_style } from '@zos/ui'
import { px } from '@zos/utils'
import { create, id } from '@zos/media'
import { loadConfig, saveConfig, rescheduleAlarms } from '../utils/schedule'
import { readFire, clearFire } from '../utils/fireLog'

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
function formatFire(f) {
  if (!f) return '--'
  let s = DAY_LABELS[f.day - 1] + ' ' + pad2(f.hour) + ':' + pad2(f.minute)
  s += ' ' + f.pre + '->' + f.post
  if (f.ladder) s += ' [' + f.ladder + ']'
  if (f.ret !== undefined) s += ' ret=' + f.ret + ' x' + f.attempts
  if (f.err) s += ' ERR:' + f.err
  if (!f.ok) s += ' !FAIL'
  return s
}

const SELECTED_COLOR = 0x33cc66
const UNSELECTED_COLOR = 0x666666
const ROW_H = px(44)

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

Page({
  build() {
    this.cfg = loadConfig()
    this.player = create(id.PLAYER)
    this.dayParams = []
    this.dayBtns = []

    let y = px(22)

    createWidget(widget.TEXT, {
      x: px(0), y, w: px(480), h: px(32),
      text: 'Alarm Volume',
      text_size: px(26),
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0xffffff
    })
    y += px(48)

    const hourGeo = { labelX: px(56), labelW: px(26), minusX: px(86), plusX: px(170), btnW: px(36), h: px(40), btnTextSize: px(22) }
    this.hourValueParam = { x: px(124), y, w: px(44), h: px(40) }
    this.buildStepper(y, 'H', this.hourValueParam, () => this.cfg.hour, (v) => (this.cfg.hour = v), 0, 23, { wrap: true, format: pad2, geo: hourGeo })

    const minGeo = { labelX: px(264), labelW: px(26), minusX: px(294), plusX: px(378), btnW: px(36), h: px(40), btnTextSize: px(22) }
    this.minuteValueParam = { x: px(332), y, w: px(44), h: px(40) }
    this.buildStepper(y, 'M', this.minuteValueParam, () => this.cfg.minute, (v) => (this.cfg.minute = v), 0, 59, { wrap: true, format: pad2, geo: minGeo })
    y += ROW_H + px(20)

    for (let i = 0; i < 7; i++) {
      const p = { x: px(75) + i * px(48), y, w: px(42), h: px(42) }
      this.dayParams.push(p)
      const btn = createWidget(widget.BUTTON, {
        ...p,
        text: DAY_LABELS[i][0],
        text_size: px(22),
        normal_color: 0x222222,
        press_color: 0x444444,
        color: this.cfg.days[i] ? SELECTED_COLOR : UNSELECTED_COLOR,
        radius: px(21),
        click_func: () => this.toggleDay(i)
      })
      this.dayBtns.push(btn)
    }
    y += px(58)

    const leadMuteGeo = { labelX: px(16), labelW: px(64), minusX: px(120), plusX: px(196), btnW: px(32), h: px(38), labelTextSize: px(18), btnTextSize: px(18) }

    this.leadValueParam = { x: px(154), y, w: px(40), h: px(38) }
    this.buildStepper(y, 'Lead', this.leadValueParam, () => this.cfg.lead, (v) => (this.cfg.lead = v), 5, 60, { format: (v) => v + 'm', geo: leadMuteGeo })

    createWidget(widget.BUTTON, {
      x: px(246), y, w: px(170), h: px(38),
      text: 'Save',
      text_size: px(20),
      normal_color: 0x2266cc,
      press_color: 0x3388ee,
      radius: px(8),
      click_func: () => this.save()
    })
    y += ROW_H

    this.muteValueParam = { x: px(154), y, w: px(40), h: px(38) }
    this.buildStepper(y, 'Mute', this.muteValueParam, () => this.cfg.mute, (v) => (this.cfg.mute = v), 1, 30, { format: (v) => v + 'm', geo: leadMuteGeo })

    createWidget(widget.BUTTON, {
      x: px(246), y, w: px(80), h: px(38),
      text: 'Test ON',
      text_size: px(15),
      normal_color: 0x447733,
      press_color: 0x559944,
      radius: px(8),
      click_func: () => {
        this.player.setVolume(100)
        this.refreshVolume()
      }
    })

    createWidget(widget.BUTTON, {
      x: px(336), y, w: px(80), h: px(38),
      text: 'Test OFF',
      text_size: px(15),
      normal_color: 0x773333,
      press_color: 0x994444,
      radius: px(8),
      click_func: () => {
        this.player.setVolume(0)
        this.refreshVolume()
      }
    })
    y += ROW_H + px(16)

    this.volumeTextParam = { x: px(0), y, w: px(480), h: px(30) }
    this.volumeText = createWidget(widget.TEXT, {
      ...this.volumeTextParam,
      text: 'Volume: --',
      text_size: px(22),
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0xaaaaaa
    })

    y += px(26)
    this.nextTextParam = { x: px(0), y, w: px(480), h: px(20) }
    this.nextText = createWidget(widget.TEXT, {
      ...this.nextTextParam,
      text: 'Next: up ' + (this.cfg.upNext || '--') + ' / down ' + (this.cfg.downNext || '--'),
      text_size: px(14),
      text_style: text_style.ELLIPSIS,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0x999999
    })

    y += px(20)
    this.upTextParam = { x: px(0), y, w: px(480), h: px(20) }
    this.upText = createWidget(widget.TEXT, {
      ...this.upTextParam,
      text: 'Up: ' + formatFire(readFire('last-up-fire')),
      text_size: px(14),
      text_style: text_style.ELLIPSIS,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0x777777
    })
    y += px(20)
    this.downTextParam = { x: px(0), y, w: px(480), h: px(20) }
    this.downText = createWidget(widget.TEXT, {
      ...this.downTextParam,
      text: 'Down: ' + formatFire(readFire('last-down-fire')),
      text_size: px(14),
      text_style: text_style.ELLIPSIS,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0x777777
    })

    this.refreshVolume()
    this.volumeTimer = setInterval(() => this.refreshVolume(), 2000)
  },

  buildStepper(y, label, valueParam, getValue, setValue, min, max, opts) {
    const format = opts.format || ((v) => '' + v)
    const wrap = !!opts.wrap
    const range = max - min + 1
    const geo = Object.assign(
      { labelX: px(20), labelW: px(150), minusX: px(310), plusX: px(376), btnW: px(56), h: px(40), labelTextSize: px(24), btnTextSize: px(28) },
      opts.geo || {}
    )

    createWidget(widget.TEXT, {
      x: geo.labelX, y, w: geo.labelW, h: geo.h,
      text: label,
      text_size: geo.labelTextSize,
      text_style: text_style.ELLIPSIS,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      color: 0xcccccc
    })

    const valueText = createWidget(widget.TEXT, {
      ...valueParam,
      text: format(getValue()),
      text_size: geo.labelTextSize,
      text_style: text_style.ELLIPSIS,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0xffffff
    })

    const refresh = () => {
      valueText.setProperty(prop.MORE, { x: valueParam.x, y: valueParam.y, w: valueParam.w, h: valueParam.h, text: format(getValue()) })
    }

    createWidget(widget.BUTTON, {
      x: geo.minusX, y, w: geo.btnW, h: geo.h,
      text: '-',
      text_size: geo.btnTextSize,
      normal_color: 0x333333,
      press_color: 0x555555,
      radius: px(8),
      click_func: () => {
        const cur = getValue()
        const v = wrap ? ((cur - min - 1 + range) % range) + min : Math.max(min, cur - 1)
        setValue(v)
        refresh()
      }
    })

    createWidget(widget.BUTTON, {
      x: geo.plusX, y, w: geo.btnW, h: geo.h,
      text: '+',
      text_size: geo.btnTextSize,
      normal_color: 0x333333,
      press_color: 0x555555,
      radius: px(8),
      click_func: () => {
        const cur = getValue()
        const v = wrap ? ((cur - min + 1) % range) + min : Math.min(max, cur + 1)
        setValue(v)
        refresh()
      }
    })

    return valueText
  },

  toggleDay(i) {
    this.cfg.days[i] = !this.cfg.days[i]
    const p = this.dayParams[i]
    this.dayBtns[i].setProperty(prop.MORE, {
      x: p.x, y: p.y, w: p.w, h: p.h,
      color: this.cfg.days[i] ? SELECTED_COLOR : UNSELECTED_COLOR
    })
  },

  refreshVolume() {
    const vol = this.player.getVolume()
    this.volumeText.setProperty(prop.MORE, { ...this.volumeTextParam, text: 'Volume: ' + vol })
  },

  refreshFireLog() {
    this.upText.setProperty(prop.MORE, { ...this.upTextParam, text: 'Up: ' + formatFire(readFire('last-up-fire')) })
    this.downText.setProperty(prop.MORE, { ...this.downTextParam, text: 'Down: ' + formatFire(readFire('last-down-fire')) })
  },

  save() {
    const hasDay = this.cfg.days.some((d) => d)
    let text = 'Saved — scheduled'

    // Persist the user's settings FIRST, on their own. Previously the only call to
    // saveConfig() lived inside rescheduleAlarms(), so anything that threw while
    // talking to @zos/alarm silently discarded the hour/minute/days/lead/mute the
    // user had just typed in — the toast said "Save error" but the far more
    // confusing symptom was reopening the app to find the old time back.
    saveConfig(this.cfg)

    // Clear the fire log before rescheduling, not after: rescheduleAlarms() ends
    // with its own saveConfig(), so it must be the last write of the Save flow.
    clearFire('last-up-fire')
    clearFire('last-down-fire')
    this.refreshFireLog()

    try {
      const ok = rescheduleAlarms(this.cfg)
      if (!ok) {
        text = hasDay ? 'Failed to schedule — try again' : 'Select at least one day'
      }
    } catch (e) {
      text = 'Save error: ' + (e && e.message ? e.message : e)
      // rescheduleAlarms() nulls cfg.upNext/downNext and the alarm ids before it
      // does any work, so a throw partway through leaves memory and disk disagreeing.
      // Re-persist so a stale "Next:" from the previous save can't survive a failure.
      saveConfig(this.cfg)
    }

    this.nextText.setProperty(prop.MORE, {
      ...this.nextTextParam,
      text: 'Next: up ' + (this.cfg.upNext || '--') + ' / down ' + (this.cfg.downNext || '--')
    })
    showToast({ text })
  },

  onDestroy() {
    if (this.volumeTimer) clearInterval(this.volumeTimer)
  }
})
