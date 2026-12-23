"""Chrome probes for the Canvas 2D conflicts listed in docs/canvas-conflicts.md.

Run from the repository root:  python -B .scratch/canvas-conflicts/experiments/canvas_probe.py
Every probe reads back device pixels through getImageData, which ignores the CTM.
"""
import json
from playwright.sync_api import sync_playwright

GROUP_ALPHA = """
() => {
  const run = (isolated) => {
    const target = document.createElement('canvas'); target.width = 100; target.height = 20
    const ctx = target.getContext('2d')
    const children = (c) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, 40, 20)
      c.fillStyle = '#000'; c.fillRect(20, 0, 40, 20)
    }
    if (isolated) {
      const off = document.createElement('canvas'); off.width = 100; off.height = 20
      children(off.getContext('2d'))
      ctx.globalAlpha = 0.5; ctx.drawImage(off, 0, 0)
    } else {
      ctx.globalAlpha = 0.5; children(ctx)
    }
    const d = ctx.getImageData(0, 0, 100, 1).data
    return { alone: d[4 * 10 + 3], overlap: d[4 * 30 + 3] }
  }
  return { perElement: run(false), offscreenOnce: run(true) }
}
"""

CLIP_DEVICE_SPACE = """
() => {
  const c = document.createElement('canvas'); c.width = 100; c.height = 20
  const ctx = c.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath(); ctx.rect(10, 0, 50, 20); ctx.clip()
  ctx.translate(40, 0)
  ctx.fillStyle = '#000'; ctx.fillRect(-100, 0, 300, 20)
  const d = ctx.getImageData(0, 0, 100, 1).data
  const a = (x) => d[4 * x + 3]
  return { x5: a(5), x30: a(30), x55: a(55), x65: a(65), x95: a(95) }
}
"""

STROKE_NON_UNIFORM = """
() => {
  const c = document.createElement('canvas'); c.width = 100; c.height = 100
  const ctx = c.getContext('2d')
  ctx.setTransform(2, 0, 0, 1, 0, 0)
  ctx.lineWidth = 10; ctx.strokeStyle = '#000'
  ctx.beginPath(); ctx.moveTo(0, 25); ctx.lineTo(50, 25); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(25, 50); ctx.lineTo(25, 95); ctx.stroke()
  const extent = (probe) => { let n = 0; for (let i = 0; i < 100; i++) if (probe(i) > 127) n++; return n }
  return {
    horizontalLineThicknessPx: extent((y) => ctx.getImageData(10, y, 1, 1).data[3]),
    verticalLineThicknessPx: extent((x) => ctx.getImageData(x, 75, 1, 1).data[3])
  }
}
"""

SHADOW_DEVICE_SPACE = """
() => {
  const run = (s) => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 120
    const ctx = c.getContext('2d')
    ctx.setTransform(s, 0, 0, s, 0, 0)
    ctx.shadowColor = '#000'; ctx.shadowBlur = 8; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0
    ctx.fillStyle = '#000'; ctx.fillRect(50 / s, 50 / s, 20 / s, 20 / s)
    const d = ctx.getImageData(0, 60, 120, 1).data
    let first = -1
    for (let x = 0; x < 50; x++) if (d[4 * x + 3] > 0) { first = x; break }
    return { blurReachPxFromRectEdge: 50 - first }
  }
  return { scale1: run(1), scale4: run(4) }
}
"""


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page()
        results = {'chrome': browser.version}
        for name, script in (('E1_group_alpha', GROUP_ALPHA), ('E2_clip_device_space', CLIP_DEVICE_SPACE),
                             ('E3_stroke_non_uniform_scale', STROKE_NON_UNIFORM), ('E4_shadow_under_scale', SHADOW_DEVICE_SPACE)):
            results[name] = page.evaluate(script)
        browser.close()
    print(json.dumps(results, indent=1))


if __name__ == '__main__':
    main()
