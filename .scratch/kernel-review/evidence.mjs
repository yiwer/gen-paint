// 评审引用的实测数字。运行：node .scratch/kernel-review/evidence.mjs
// 原生内存一节同步建 9,000 次计划，约 19 秒，默认跳过；需要时加 --memory。在提交 f8d1775 上它会占到约 4 GB 并崩溃。
import { readFileSync } from 'node:fs'
import { decodeJSON } from '../../src/decode.mjs'
import { preparePublication } from '../../src/publish.mjs'
import { loadAtlas } from '../../examples/atlas.mjs'
import { loadExample } from '../../examples/editorial.mjs'
import { loadCollection } from '../../examples/collections.mjs'

const root = new URL('../../examples/', import.meta.url), read = f => readFileSync(new URL(f, root))
const pick = o => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, read(f)]))
const say = (k, v) => console.log('  ' + k + '：' + (typeof v === 'string' ? v : JSON.stringify(v)))
const title = t => console.log('\n' + t)

// ── 八份稿件 ────────────────────────────────────────────────────────────
const boardDesign = decodeJSON(read('line-board/board.design.json'))
const drafts = {
  folio: { design: decodeJSON(read('folio.design.json')), data: decodeJSON(read('folio.data.json')),
    bytes: pick({ han: 'assets/fonts/han.ttf', latin: 'assets/fonts/latin.ttf', arabic: 'assets/fonts/arabic.ttf', coast: 'assets/coast.jpg' }) },
  magazine: loadExample('magazine'), volume: loadExample('volume'), festival: loadExample('festival'), atlas: loadAtlas(),
  catalog: loadCollection('catalog'), report: loadCollection('report'),
  board: { design: boardDesign, data: decodeJSON(read('line-board/demo.data.json')),
    bytes: pick(Object.fromEntries(Object.entries(boardDesign.resources).map(([k, r]) => [k, 'line-board/' + r.uri]))) },
}
const each = (v, f, p = '') => v && typeof v === 'object' && typeof v.cel !== 'string'
  ? Object.entries(v).forEach(([k, x]) => each(x, f, p + '/' + k)) : f(v, p)

// ── 探针用的最小稿件 ────────────────────────────────────────────────────
const { han, latin } = drafts.atlas.design.resources
const fonts = { resources: { han, latin }, bytes: { han: drafts.atlas.bytes.han, latin: drafts.atlas.bytes.latin } }
const items = { version: 'types/0.2', root: { record: { items: { list: { record: { id: 'string' } }, max: 60 } } } }
const list = n => ({ items: Array.from({ length: n }, (_, i) => ({ id: 'k' + i })) })
const repeat = { list: { cel: 'root.items' }, as: 'i', key: { cel: 'i.id' } }
const stream = { kind: 'stream', padding: [2000, 8000, 2000, 2000], gap: 1000 }
const doc = (body, o = {}) => ({ version: 'design/0.7', expression: 'cel-core/0.3', schema: o.schema ?? { version: 'types/0.2', root: { record: {} } },
  resources: fonts.resources, ...(o.components ? { components: o.components } : {}),
  outputs: o.outputs ?? [{ id: 'o', width: o.w ?? 100000, height: o.h ?? 100000, layout: o.layout ?? { kind: 'single' }, ...o.output, body }] })
const rect = (id, o) => ({ kind: 'rect', id, x: 0, y: 0, width: { cel: 'box.width' }, height: { cel: 'box.height' }, fill: '#123456', ...o })
const span = (text, o) => ({ text, size: 4000, language: 'zh', fonts: ['han', 'latin'], fill: '#000000', ...o })
const story = (id, spans, o) => ({ kind: 'story', id, frames: 'box', lineHeight: 6000, baseline: 4500, direction: 'ltr', align: 'start', spans: [spans], ...o })
const row = (body, height = 8000) => ({ kind: 'row', id: 'row', cells: [{ width: { fr: 1 }, height, body }] })
const run = (d, data = {}) => preparePublication(d, fonts.bytes).compose(data)
const attempt = f => { try { return f() } catch (e) { return `✗ ${e.phase ?? ''}/${e.code ?? e.name}` } }
const ok = (d, data) => attempt(() => (run(d, data), '✓'))
const widths = r => { const flat = o => o.flatMap(x => x.ops ? flat(x.ops) : [x]); return flat(r.paint.pages[0].ops).filter(o => o.op === 'rect').map(o => o.width) }

title('1 同一长度，三处切分')
const grid = (L, n) => attempt(() => widths(run(doc({ kind: 'repeat', id: 'g', repeat, layout: { kind: 'grid', columns: n, gap: [0, 0] }, body: rect('r') }, { schema: items, w: L, h: 10 }), list(n))))
const tracks = (L, fr) => attempt(() => widths(run(doc({ kind: 'tracks', id: 't', axis: 'x', children: fr.map((w, i) => ({ fr: w, body: rect('r' + i) })) }, { w: L, h: 10 }))))
const cells = (L, fr) => attempt(() => widths(run(doc({ kind: 'row', id: 'row', cells: fr.map((w, i) => ({ width: { fr: w }, height: 10, body: rect('r' + i) })) },
  { schema: items, w: L, h: 100, layout: { ...stream, padding: [0, 0, 0, 0] }, output: { repeat } }), list(1))))
say('10 按 1:1:1，grid / tracks / cells', [grid(10, 3), tracks(10, [1, 1, 1]), cells(10, [1, 1, 1])])
say('1000 按 1:1:98，tracks / cells', [tracks(1000, [1, 1, 98]), cells(1000, [1, 1, 98])])
say('100 按 1:999，tracks / cells', [tracks(100, [1, 999]), cells(100, [1, 999])])
const edges = w => w.reduce((a, x) => [...a, a.at(-1) + x], [0])
let apart = 0
for (let L = 1000; L < 1060; L++) { const a = edges(grid(L, 3)), b = edges(grid(L, 6)); for (const i of [1, 2]) if (a[i] !== b[2 * i]) apart++ }
say('60 种宽度，3 栏与 6 栏的公共边不重合', apart + ' / 120')

title('2 几何表达式在说什么')
const geometry = /\/(x|y|width|height|cx|cy|r|baseline|lineHeight|size|start|end|gap|padding|step|tileHeight|textLimit|value)(\/\d+)*$/
const kinds = {}, where = {}
for (const [name, { design }] of Object.entries(drafts)) each(design, (v, p) => {
  const q = v?.cel?.replace(/'[^']*'/g, "''")
  if (!q || !/[-+*/]/.test(q) || /''|string\(|decimal/.test(q) || !geometry.test(p)) return
  const k = /(38|36)\s*\/\s*100/.test(q) ? '光学居中，系数手抄' : /^\(*(sx|sy|u|em|logo|w|h) \* \d+ \/ \d+\)*( \* 2)?$/.test(q) ? '参考尺寸的比例'
    : /\/ 2/.test(q) ? '居中' : /\) - \(|^h - |^w - /.test(q) ? '两条边之差' : '其他'
  kinds[k] = (kinds[k] ?? 0) + 1
  ;(where[name] ??= {})[k] = (where[name][k] ?? 0) + 1
})
say('带算术的几何表达式', kinds)
for (const [name, k] of Object.entries(where)) say('  ' + name, `${Object.values(k).reduce((a, b) => a + b)} 条，${JSON.stringify(k)}`)

title('3 几乎对齐：并排两行的基线相差 0.1 至 2 mm')
for (const [name, d] of Object.entries(drafts)) {
  const { paint, trace } = preparePublication(d.design, d.bytes).compose(d.data)
  const lines = trace.flatMap(t => (t.lines ?? []).map(l => ({ page: t.page, node: t.node, y: l.baseline, h: l.direction !== 'ttb' && l.runs.length > 0,
    x: Math.min(...l.runs.map(r => r.x)), end: Math.max(...l.runs.map(r => r.x + r.advance)) }))).filter(l => l.h)
  const near = new Map()
  for (const a of lines) for (const b of lines) {
    const gap = b.y - a.y
    if (a.page === b.page && gap >= 100 && gap <= 2000 && (a.end <= b.x || b.end <= a.x)) {
      const k = (a.node === b.node ? a.node + ' 左右两栏' : [a.node, b.node].sort().join(' 与 ')) + ' 差 ' + gap / 1000 + ' mm'
      near.set(k, (near.get(k) ?? 0) + 1)
    }
  }
  say(name, [...near].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ×${n}`).join('；') || '无')
}

title('4 同一决定写了几遍')
let texts = 0, spaced = 0
for (const { design } of Object.values(drafts)) each(design.outputs, (v, p) => { if (p.endsWith('/text') && typeof v === 'string') { texts++; if (/ {2,}/.test(v)) spaced++ } }), each(design.components ?? {}, (v, p) => { if (p.endsWith('/text') && typeof v === 'string') { texts++; if (/ {2,}/.test(v)) spaced++ } })
say('字面文本用连续空格拉开间距', `${spaced} / ${texts}`)
for (const name of ['folio', 'magazine', 'catalog', 'report', 'atlas']) {
  let margin = 0, stacks = 0
  const colors = {}, { outputs, components = {} } = drafts[name].design
  each([outputs, components], (v, p) => {
    if (v === 12000) margin++
    if (p.endsWith('/fonts/0')) stacks++
    for (const c of String(v?.cel ?? v).match(/#[0-9A-F]{6}/gi) ?? []) colors[c] = (colors[c] ?? 0) + 1
  })
  say(name, `边距 12000 写 ${margin} 次，最常见颜色写 ${Math.max(...Object.values(colors))} 次，字体组合写 ${stacks} 次`)
}

title('5 能力边界（design/0.7）')
const text = { output: { repeat }, schema: items, layout: stream, h: 30000 }
const flow = body => ok(doc(body, { layout: { kind: 'flow', firstFrames: [[2000, 2000, 90000, 60000]] }, h: 80000 }))
const pair = (a, b) => ({ kind: 'group', id: 'g', children: [a, b] })
const header = cel => ok(doc(row(rect('r')), { ...text, output: { repeat, background: story('bg', span({ cel }), { frames: [[2000, 0, 80000, 6000]] }) } }), list(9))
say('连续正文里夹一行表格', flow(pair(story('s', span('正文')), row(rect('r')))))
say('连续正文里夹一张插图', flow(pair(story('s', span('正文')), rect('r', { width: 9000, height: 9000 }))))
say('记录流里直接放一段文字', ok(doc(story('s', span('正文')), text), list(3)))
say('记录流分两栏', ok(doc(row(rect('r')), { ...text, layout: { ...stream, columns: 2 } }), list(3)))
say('自动行高的单元放「图标 + 文字」', ok(doc(row(pair(rect('ic', { width: 900, height: 900 }), story('s', span('甲乙'))), 'auto'), text), list(3)))
say('页眉写当前页码', header('string(page.number)'))
say('页眉写总页数', header('string(page.total)'))
say('行内读取页码', ok(doc(row(story('c', span({ cel: 'string(page.number)' }))), text), list(9)))
say('圆形出血到页外', ok(doc({ kind: 'circle', id: 'c', cx: 0, cy: 0, r: 20000, fill: '#FF0000' })))
say('旋转一组', ok(doc({ kind: 'group', id: 'g', rotate: 90, children: [rect('r')] })))
say('圆角', ok(doc(rect('r', { radius: 2000 }))))
say('字距', ok(doc(story('h', span('ABC', { letterSpacing: 200 })))))
say('段间距', ok(doc(story('h', span('甲\n乙'), { paragraphSpacing: 2000 }))))
const use = (id, component) => ({ kind: 'use', id, component, args: {} })
say('两个组件内部各有一个 surface 节点', ok(doc(pair(use('a', 'A'), use('b', 'B')), { components: { A: { params: {}, body: rect('surface') }, B: { params: {}, body: rect('surface') } } })))
const ratio = { version: 'types/0.2', root: { record: { r: { decimal: 2, unit: 'ratio' }, m: { decimal: 2, unit: 'CNY' }, n: 'int' } } }, sample = { r: '0.73', m: '1.00', n: 3 }
for (const cel of ['box.height * 73 / 100', 'box.height * 0.73', 'box.height * root.r', 'root.n + box.width - 3']) say('height = ' + cel, ok(doc(rect('a', { height: { cel: cel.replace('box.width', 'box.height') } }), { schema: ratio }), sample))
say('金额 × 3', ok(doc(story('s', span({ cel: 'string(root.m * 3)' })), { schema: ratio }), sample))
const cover = after => ok(doc(null, { outputs: [{ id: 'cover', width: { cel: '1000 + facts.inside.pages * 80' }, height: 5000, layout: { kind: 'single' }, ...after, body: rect('c') },
  { id: 'inside', width: 5000, height: 5000, layout: { kind: 'single' }, body: rect('i') }] }))
say('引用 facts.inside.pages，不写 after / 写 after', [cover({}), cover({ after: ['inside'] })])

title('6 最小行距由字母决定')
const plan = preparePublication(doc(story('h', span({ cel: 'root.t' }, { size: 10000 }), { lineHeight: { cel: 'root.l' }, baseline: { cel: 'root.b' } }),
  { schema: { version: 'types/0.2', root: { record: { l: 'int', b: 'int', t: 'string' } } } }), fonts.bytes)
for (const t of ['AHX', 'Agypq', '山海之间']) {
  let least
  for (let l = 13000; l >= 6000; l -= 100) {
    let fits = false
    for (let b = 6000; b <= 10000 && !fits; b += 50) fits = attempt(() => (plan.compose({ l, b: Math.min(l, b), t }), true)) === true
    if (!fits) break
    least = l
  }
  say(t, `字号的 ${least / 10000} 倍`)
}

title('7 段落怎样分到几栏：规范的例子，依次容 3、2、2 行，放 6 行，两端至少 2 行')
const column = (i, n) => [i * 10000, 0, 4000, n * 6000]
const pieces = (frames, layout) => attempt(() => run(doc(story('s', span('山'.repeat(6)), { frames }), { layout: { kind: 'flow', orphans: 2, widows: 2, ...layout } }))
  .trace.map(t => frames.map((_, i) => t.lines.filter(l => l.frame === i).length)))
const three = [column(0, 3), column(1, 2), column(2, 2)]
say('三个框各占一页（现有测试的写法）', pieces([column(0, 2)], { firstFrames: [column(0, 3)] }))
say('三栏在同一页，不限页数 / 限 1 页', [pieces(three), pieces(three, { maxPages: 1 })])

if (process.argv.includes('--memory')) {
  title('8 同步连续 prepare 时的原生内存')
  const d = doc(story('h', span('AHX', { size: 10000 }), { lineHeight: 13000, baseline: 10000 }))
  let n = 0
  try { while (n < 9000) { run(d); n++ } say('结果', n + ' 次无失败') } catch (e) { say(`第 ${n + 1} 次`, `${e.name}：${e.message}（错误码 ${e.code ?? '无'}）`) }
  say('常驻内存', Math.round(process.memoryUsage().rss / 1048576) + ' MB')
}
