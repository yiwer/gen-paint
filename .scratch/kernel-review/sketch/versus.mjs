// 运行：node .scratch/kernel-review/sketch/versus.mjs [输出目录]
// 同一组框、同一份文字，分别交给现行的正文流和草图内核，逐个比较字形的位置。
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { compose } from './kernel.mjs'
import { design as base, data, files } from './demo.mjs'
import { breathe, first, random, step } from './parts.mjs'
import { encodeSVG } from '../../../src/paint.mjs'
import { preparePublication } from '../../../src/publish.mjs'

if (process.argv[2]) mkdirSync(process.argv[2], { recursive: true })
const flat = ops => ops.flatMap(o => o.ops ? flat(o.ops) : o.op === 'outline' ? [o] : [])

// ── 一、栏里压着障碍 ────────────────────────────────────────────────
// 同一组框、同一份文字，分别交给两套引擎。每段在每个框里至少留两行。
const resources = Object.fromEntries(Object.entries(files).map(([id, bytes]) =>
  [id, { kind: 'font', mediaType: 'font/ttf', uri: id + '.ttf', sha256: createHash('sha256').update(bytes).digest('hex') }]))
function both([W, H], frames, paragraphs, align, box) {
  const span = { text: { cel: 'root.text' }, fonts: ['latin', 'han'], language: 'zh-Hans', size: 3200, fill: '#1b2a2f' }
  const frame = ([x, y, w, h]) => ({ kind: 'layer', pad: [y, W - x - w, H - y - h, x], children: [
    { kind: 'region', avoid: box && [[box[0] - x, box[1] - y, box[2], box[3]]] }] })
  return [
    () => preparePublication({ version: 'design/0.7', expression: 'cel-core/0.3', resources, schema: { version: 'types/0.2', root: { record: { text: 'string' } } },
      outputs: [{ id: 'o', width: W, height: H, layout: { kind: 'flow', orphans: 2, widows: 2, maxPages: 60 }, body: { kind: 'story', id: 's', frames, ...(box && { exclusions: [box] }),
        lineHeight: step, baseline: first, direction: 'ltr', align, punctuation: 'compress', spans: [span] } }] }, files).compose({ text: paragraphs.join('\n') }),
    () => compose({ ...base, size: [W, H], styles: { plain: { ...base.styles.body, indent: 0, align } }, body: { kind: 'use',
      component: { kind: 'layer', children: frames.map(frame) }, children: [{ kind: 'text', style: 'plain', for: '=data.paragraphs', text: '=row' }] } }, { paragraphs }, files),
  ].map(run => { try { return run().paint } catch (e) { if (!e.code) throw e } })
}
const place = paint => JSON.stringify(paint.pages.map(p => flat(p.ops).map(o => [o.x, o.y, paint.outlines[o.ref]])))
// 按页、按框列出各行，一行用行里的字形代表。
const rows = (paint, frames) => paint.pages.map(p => frames.map(([x, , w]) =>
  [...new Map(flat(p.ops).filter(o => o.x >= x - 2000 && o.x < x + w).map(o => [o.y, JSON.stringify(paint.outlines[o.ref])])).values()]))
// 正文结束之前，放得下两行却整个空着的框。
const empty = (paint, frames) => {
  const cells = rows(paint, frames).flatMap(p => p.map((lines, i) => [lines.length, frames[i][3] / step]))
  return cells.slice(0, cells.findLastIndex(([n]) => n)).filter(([n, room]) => !n && room > 1).length
}

const text = [...data.tide, ...data.wind, ...data.end, ...data.tide, ...data.end, ...data.wind], tail = []
let same = 0, glyphs = 0
for (let k = 0; k < 40; k++) {
  const box = [30000 + k * 7919 % 50000, 30000 + k * 5333 % 120000, 20000 + k * 3571 % 50000, 12000 + k * 2777 % 60000]
  const frames = [[14000, 20000, 60000, 156800 - k % 5 * step], [81000, 20000, 75000, 112000 + k % 7 * step]]
  const [now, next] = both([170000, 240000], frames, text, 'justify', box)
  if (place(now) === place(next)) {
    same++
    glyphs += now.pages.reduce((n, p) => n + flat(p.ops).length, 0)
  } else tail.push([now, next].map(p => rows(p, frames)[0].map(lines => lines.length).join('＋')).join(' 对 '))
  // 留一组图。提交 f8d1775 的正文流在这一组把右栏空着。蓝框是两栏，色块是障碍。
  if (k === 21 && process.argv[2]) [now, next].forEach((p, i) => {
    const marks = [...frames, box].map(([x, y, w, h], j) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${j < 2 ? 'none' : '#f3ecdf'}" stroke="${j < 2 ? '#1f7fd1' : 'none'}" stroke-width="200"/>`)
    writeFileSync(`${process.argv[2]}/split.${['now', 'sketch'][i]}.svg`, encodeSVG(p)[0].replace('</svg>', marks.join('') + '</svg>'))
  })
  await breathe()
}
console.log(`两栏不等宽、中间压着一块图：40 组里 ${same} 组与现行正文流逐字形位置相同，共 ${glyphs} 个字形`)
if (tail.length) console.log(`其余 ${tail.length} 组第 1 页左右栏的行数，现行对草图：${tail.join('；')}`)

// ── 二、窄小的栏最考验段落怎样分 ────────────────────────────────────────
// 每段只用一个独有的字，从字形就能看出一行属于哪一段。
const letters = [...'潮海水风月书读者'], count = { 相同: 0, 都排不出: 0, 现行空栏更多: 0, 草图空栏更多: 0, 空栏一样多但位置不同: 0, 只有现行排不出: 0, 只有草图排不出: 0 }
const pick = random(7)
let lonely = 0, lost = 0
for (let k = 0; k < 400; k++) {
  const n = 2 + pick(3), frames = []
  for (let i = 0, x = 5000; i < n; i++) { const w = 22000 + pick(18) * 2000; frames.push([x, 0, w, (1 + pick(6)) * step]); x += w + 5000 }
  const [x, , w] = frames.at(-1), words = letters.slice(0, 2 + pick(5)).map(c => c.repeat(1 + pick(130))), pair = both([x + w + 5000, 60000], frames, words, 'start')
  const [now, next] = pair
  if (next && next.pages.flatMap(p => flat(p.ops)).length !== words.join('').length) lost++
  if (!now || !next) count[now ? '只有草图排不出' : next ? '只有现行排不出' : '都排不出']++
  else {
    const more = empty(now, frames) - empty(next, frames)
    count[place(now) === place(next) ? '相同' : more > 0 ? '现行空栏更多' : more < 0 ? '草图空栏更多' : '空栏一样多但位置不同']++
    for (const paint of pair) {
      const parts = new Map()
      rows(paint, frames).flat().forEach(lines => new Set(lines).forEach(c => parts.set(c, [...parts.get(c) ?? [], lines.filter(l => l === c).length])))
      if ([...parts.values()].some(p => p.length > 1 && Math.min(...p) < 2)) lonely++
    }
  }
  await breathe()
}
console.log(`随机的窄小栏 400 组：${Object.entries(count).map(([k, n]) => k + ' ' + n).join('，')}；两边都排得出的里面，留下单行的 ${lonely} 组；草图漏字或重字的 ${lost} 组`)
const three = [3, 2, 2].map((n, i) => [5000 + i * 53000, 0, 48000, n * step])
console.log(`规范的例子，三栏依次容 3、2、2 行，放 6 行：${both([170000, 60000], three, ['潮'.repeat(87)], 'start').map((p, i) => ['现行', '草图'][i] + ' ' + JSON.stringify(rows(p, three).map(page => page.map(l => l.length)))).join('，')}`)
