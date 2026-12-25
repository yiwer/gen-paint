// 运行：node .scratch/kernel-review/sketch/example.mjs [输出目录]
// 从这里开始看。同一份内容灌进三个页面组件，排成三种开本。内容里没有一处坐标，换开本时一个字也不用改。
import { mkdirSync, writeFileSync } from 'node:fs'
import { compose } from './kernel.mjs'
import { design, data as d, files } from './demo.mjs'
import { reading } from './parts.mjs'
import { encodeSVG, validatePaint } from '../../../src/paint.mjs'

// ── 内容 ────────────────────────────────────────────────────────────────
// 标题、带脚注的正文、跨栏跨页时重画表头的表格、底色盒。
const cell = (text, more) => ({ kind: 'text', style: 'cell', text, ...more }), end = { align: 'end' }, quiet = { style: 'note' }
const row = children => ({ kind: 'split', axis: 'x', tracks: 'ledger', align: 'baseline', children })
const children = [
  { kind: 'text', style: 'head', keep: true, text: '=data.title' },
  { kind: 'flow', space: 5600, children: [{ kind: 'text', style: 'body', for: '=data.paragraphs', text: '=row.text',
    notes: [{ kind: 'text', style: 'note', at: '=row.mark', text: '{row.mark}{row.note}' }] }] },
  { kind: 'flow', space: 5600,
    carry: row([cell('书名', quiet), cell('册', { ...quiet, ...end }), cell('单价', { ...quiet, ...end }), cell('小计', { ...quiet, ...end })]),
    children: [{ ...row([cell('=row.name'), cell('=row.count', end), cell('{row.price|money}', end), cell('{row.sum|money}', end)]), for: '=data.books' }] },
  { kind: 'use', component: 'box', space: 5600, children: [{ kind: 'text', style: 'body', for: '=data.end', text: '=row' }] } ]

// ── 组件 ────────────────────────────────────────────────────────────────
// 底色盒跟着内容长高，也能跨栏、跨页。
const box = { kind: 'layer', children: [{ kind: 'shape', fill: 'sand' },
  { kind: 'layer', pad: [3000, 3000, 3000, 3000], children: [{ kind: 'region' }] }] }
const region = { kind: 'region' }, full = { size: { fr: 1 } }
const rule = { kind: 'layer', h: 5000, children: [{ kind: 'shape', w: 18000, h: 200, anchor: ['start', 'middle'], fill: 'quiet' }] }
const notes = { kind: 'region', name: 'notes', size: 'auto', carry: rule }
const folio = { kind: 'text', style: 'note', size: 12000, text: '第 {page.number} 页，共 {page.total} 页' }
const page = (margin, children) => ({ kind: 'layer', pad: [margin, margin, 6000, margin], children: [{ kind: 'split', axis: 'y', children: [...children, folio] }] })
const beside = children => ({ kind: 'split', axis: 'x', gap: 7000, ...full, children })

// 一条注落在正文后面的第一个注区。注区写在哪里，注就排在哪里。
const formats = {
  书页: { size: [170000, 240000], page: page(14000, [beside([region, region]), notes]) },
  手机: { size: [80000, 160000], page: page(6000, [{ ...region, ...full }, notes]) },
  横幅: { size: [300000, 150000], page: page(14000, [beside([region, region, region,
    { kind: 'split', axis: 'y', size: 46000, children: [notes, { kind: 'layer', ...full, children: [] }] }])]) },
}

const paragraphs = d.tide.map((text, i) => ({ text: text.replace('。', `〔${i + 1}〕。`), mark: `〔${i + 1}〕`, note: ['当天潮高零点四米，是全月最低的一次。', '按进门时间计，两小时以内再次进门算折返。', '人数由值班的人在门口手工记录，十五分钟合计一次。'][i] }))
const data = { title: d.title, books: d.books, end: d.end, paragraphs }
if (process.argv[2]) mkdirSync(process.argv[2], { recursive: true })
let first
for (const [name, { size, page }] of Object.entries(formats)) {
  const r = compose({ ...design, size, components: { page, box }, body: { kind: 'use', component: 'page', children } }, data, files), text = reading(r)
  validatePaint(r.paint)
  console.log(`${name}：${size.map(v => v / 1000).join(' × ')} mm，${r.pages.length} 页，Paint 通过现行校验${text === (first ??= text) ? '' : '，但正文和第一种开本不同'}`)
  if (text !== first) process.exitCode = 1
  if (process.argv[2]) encodeSVG(r.paint).forEach((s, i) => writeFileSync(`${process.argv[2]}/example.${Object.keys(formats).indexOf(name) + 1}.${i + 1}.svg`, s))
}
