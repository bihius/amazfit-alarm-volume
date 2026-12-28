import { createWidget, widget, align, prop, showToast, text_style } from '@zos/ui'
import { px } from '@zos/utils'
import { loadConfig, saveConfig, rescheduleAlarms } from '../utils/schedule'

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

const SELECTED_COLOR = 0x33cc66
const UNSELECTED_COLOR = 0x666666

function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

Page({
  build() {
    this.cfg = loadConfig()
    this.dayParams = []
    this.dayBtns = []

    let y = px(30)

    createWidget(widget.TEXT, {
      x: px(0), y, w: px(480), h: px(36),
      text: 'Alarm Volume',
      text_size: px(28),
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0xffffff
    })
    y += px(44)

    // Hour row: big [-] value [+]
    this.hourValueParam = { x: px(200), y, w: px(80), h: px(56) }
    this.buildBigStepper(y, () => this.cfg.hour, (v) => (this.cfg.hour = v), 0, 23, 1, {
      wrap: true,
      format: pad2,
      btnH: px(56),
      valueH: px(56)
    })
    y += px(64)

    // Minute row: big [-] value [+], steps by 5 for fast selection
    this.minuteValueParam = { x: px(200), y, w: px(80), h: px(56) }
    this.buildBigStepper(y, () => this.cfg.minute, (v) => (this.cfg.minute = v), 0, 55, 5, {
      wrap: true,
      format: pad2,
      btnH: px(56),
      valueH: px(56)
    })
    y += px(64)

    // Day-of-week toggles
    for (let i = 0; i < 7; i++) {
      const p = { x: px(60) + i * px(52), y, w: px(44), h: px(44) }
      this.dayParams.push(p)
      const btn = createWidget(widget.BUTTON, {
        ...p,
        text: DAY_LABELS[i],
        text_size: px(24),
        normal_color: 0x222222,
        press_color: 0x444444,
        color: this.cfg.days[i] ? SELECTED_COLOR : UNSELECTED_COLOR,
        radius: px(22),
        click_func: () => this.toggleDay(i)
      })
      this.dayBtns.push(btn)
    }
    y += px(54)

    // Lead row
    this.leadValueParam = { x: px(200), y, w: px(80), h: px(50) }
    this.buildBigStepper(y, () => this.cfg.lead, (v) => (this.cfg.lead = v), 5, 60, 5, {
      format: (v) => v + 'm',
      label: 'Lead',
      btnH: px(50),
      valueH: px(50)
    })
    y += px(58)

    // Mute row
    this.muteValueParam = { x: px(200), y, w: px(80), h: px(50) }
    this.buildBigStepper(y, () => this.cfg.mute, (v) => (this.cfg.mute = v), 1, 30, 1, {
      format: (v) => v + 'm',
      label: 'Mute',
      btnH: px(50),
      valueH: px(50)
    })
    y += px(62)

    // Big Save button
    createWidget(widget.BUTTON, {
      x: px(120), y, w: px(240), h: px(56),
      text: 'Save',
      text_size: px(26),
      normal_color: 0x2266cc,
      press_color: 0x3388ee,
      radius: px(12),
      click_func: () => this.save()
    })
  },

  buildBigStepper(y, getValue, setValue, min, max, step, opts) {
    const format = opts.format || ((v) => '' + v)
    const wrap = !!opts.wrap
    const label = opts.label || null
    const btnW = px(80)
    const btnH = opts.btnH || px(60)
    const valueW = px(80)
    const valueH = opts.valueH || px(60)
    const btnTextSize = px(36)
    const valueTextSize = px(36)
    const labelTextSize = px(20)

    // Range for wrap calculation
    const range = Math.floor((max - min) / step) + 1

    const minusX = px(80)
    const plusX = px(320)
    const valueX = px(200)

    if (label) {
      createWidget(widget.TEXT, {
        x: px(0), y, w: px(70), h: btnH,
        text: label,
        text_size: labelTextSize,
        text_style: text_style.ELLIPSIS,
        align_h: align.RIGHT,
        align_v: align.CENTER_V,
        color: 0xcccccc
      })
    }

    const valueParam = { x: valueX, y, w: valueW, h: valueH }
    const valueText = createWidget(widget.TEXT, {
      ...valueParam,
      text: format(getValue()),
      text_size: valueTextSize,
      text_style: text_style.ELLIPSIS,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      color: 0xffffff
    })

    const refresh = () => {
      valueText.setProperty(prop.MORE, { ...valueParam, text: format(getValue()) })
    }

    createWidget(widget.BUTTON, {
      x: minusX, y, w: btnW, h: btnH,
      text: '−',
      text_size: btnTextSize,
      normal_color: 0x333333,
      press_color: 0x555555,
      radius: px(12),
      click_func: () => {
        const cur = getValue()
        let v
        if (wrap) {
          const idx = Math.round((cur - min) / step)
          v = min + ((idx - 1 + range) % range) * step
        } else {
          v = Math.max(min, cur - step)
        }
        setValue(v)
        refresh()
      }
    })

    createWidget(widget.BUTTON, {
      x: plusX, y, w: btnW, h: btnH,
      text: '+',
      text_size: btnTextSize,
      normal_color: 0x333333,
      press_color: 0x555555,
      radius: px(12),
      click_func: () => {
        const cur = getValue()
        let v
        if (wrap) {
          const idx = Math.round((cur - min) / step)
          v = min + ((idx + 1) % range) * step
        } else {
          v = Math.min(max, cur + step)
        }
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

  save() {
    const hasDay = this.cfg.days.some((d) => d)
    let text = 'Saved'

    saveConfig(this.cfg)

    try {
      const ok = rescheduleAlarms(this.cfg)
      if (!ok) {
        text = hasDay ? 'Schedule failed' : 'Select a day'
      }
    } catch (e) {
      text = 'Save error'
      saveConfig(this.cfg)
    }

    showToast({ text })
  }
})
