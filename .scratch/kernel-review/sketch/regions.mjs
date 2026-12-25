// 运行：node .scratch/kernel-review/sketch/regions.mjs [输出目录]
// 试方案里最要紧的一条：页、分栏段、带内容的组件，能不能是同一件事。
import { mkdirSync, writeFileSync } from 'node:fs'
import { compose, check } from './kernel.mjs'
import { design as base, data, files } from './demo.mjs'
import { breathe, columns, first, full, heights, paper, prose, reading, region, step, stray, unsteady } from './parts.mjs'
import { encodeSVG, validatePaint } from '../../../src/paint.mjs'

// ── 一、同一页里换几次栏数 ──────────────────────────────────────────────
// 依次是两栏正文、通栏引文、通栏标题加三栏正文、分两栏续排的表格、标题跨栏的底色盒。
const ledger = base.body.children.find(child => child.carry)
const components = {
  // 标题属于组件，每一片都重画；正文从调用处灌进来，只有一份。
  note: { kind: 'layer', children: [
    { kind: 'shape', fill: '=args.tint' },
    { kind: 'layer', pad: [5600, 5600, 5600, 5600], children: [
      { kind: 'split', axis: 'y', gap: 5600, children: [
        { kind: 'text', size: 'auto', style: 'head', text: '=args.title' },
        { kind: 'layer', size: { fr: 1 }, children: [columns(2)] } ] } ] } ] },
}
const design = { ...base, components,
  styles: { ...base.styles, quote: { ...base.styles.head, size: 7600, leading: 11200, align: 'center' } },
  // 页面组件只给一个通栏区域。分几栏由内容决定。
  body: { kind: 'use', component: paper(region), children: [
    { kind: 'use', component: columns(2), children: [prose('tide')] },
    { kind: 'text', style: 'quote', space: 5600, text: '它允许人改变主意。' },
    { kind: 'text', style: 'head', keep: true, space: 5600, text: '=data.sections.wind' },
    { kind: 'use', component: columns(3), children: [prose('wind')] },
    { kind: 'use', component: columns(2), space: 5600, children: [ledger] },
    { kind: 'use', component: 'note', args: { title: '=data.sections.end', tint: 'sand' }, space: 5600, children: [prose('end')] } ] },
}

const started = performance.now(), r = compose(design, data, files), ms = performance.now() - started
validatePaint(r.paint)
console.log(`混排稿：${r.pages.length} 页，含塑形 ${ms.toFixed(0)} ms，Paint 通过现行校验；试排 ${r.stats.tries} 次`)
console.log(`正文区共 ${r.pages.reduce((n, p) => n + p.baselines.length, 0)} 条基线，偏离网格 ${stray(r)} 条`)
if (process.argv[2]) {
  mkdirSync(process.argv[2], { recursive: true })
  encodeSVG(r.paint).forEach((s, i) => writeFileSync(`${process.argv[2]}/regions.${i + 1}.svg`, s))
}

const expected = reading(r), seen = new Set()
let most = 0
const broken = heights.filter(h => {
  const t = compose({ ...design, size: [design.size[0], h] }, data, files)
  seen.add(t.pages.length)
  most = Math.max(most, t.stats.tries)
  return reading(t) !== expected || stray(t)
})
console.log(`40 种页高排成 ${[...seen].sort((a, b) => a - b).join('、')} 页，漏字、重字、乱序或离格 ${broken.length} 次，最多试排 ${most} 次`)
console.log(`页级也求均衡时，试排 ${compose({ ...design, body: { ...design.body, balance: true } }, data, files).stats.tries} 次`)
// 末页左右两栏各排了几行，直接数。求不求均衡，正文都不该变。
const plain = [true, false].map(balance => heights.map(h => compose({ ...base, size: [base.size[0], h],
  body: { kind: 'use', balance, component: paper(columns(2)), children: ['tide', 'wind', 'end'].map(prose) } }, data, files)))
const [even, uneven] = plain.map(all => Math.max(...all.map(({ pages }) => {
  const p = pages.at(-1), [a, b] = p.regions.map(q => p.baselines.filter(([x]) => x === q.x).length)
  return Math.abs(a - b)
})))
console.log(`两栏正文，40 种页高：末页左右两栏最多差 ${even} 行；不求均衡时最多差 ${uneven} 行；漏字、重字、乱序或离格 ${unsteady(plain.flat())} 次`)

// ── 二、组件怎样组合 ────────────────────────────────────────────────────
// 页面组件接着页面组件写：sheet 只有一个通栏区域，spread 用它，再把两栏放进去。与直接写成一个的结果对照。
const closed = node => JSON.parse(JSON.stringify(node).replaceAll('data.', 'args.'))
const pass = from => Object.fromEntries(['title', 'deck', 'issue'].map(name => [name, `=${from}.${name}`]))
const spread = { kind: 'use', component: 'sheet', args: pass('args'), children: [{ ...columns(2), size: { fr: 1 } }] }
const stacked = compose({ ...base, components: { sheet: closed(paper(region)), spread }, body: { ...base.body, component: 'spread', args: pass('data') } }, data, files)
console.log(`\n两栏页接着通栏页写，与直接写成一个：Paint ${JSON.stringify(stacked.paint) === JSON.stringify(compose(base, data, files).paint) ? '逐字节相同' : '不同'}`)

// 封面是占满一页的一项，每一章是一次占满余地的 use，各用各的页面组件。
const face = { kind: 'layer', children: [{ kind: 'shape', fill: 'sea' }, { kind: 'layer', pad: [60000, 'margin', 0, 'margin'], children: [{ kind: 'text', style: 'title', text: '=data.title' }] }] }
const chapter = (component, children) => ({ kind: 'use', ...full, component, children })
const parts = body => compose({ ...base, body }, { ...data, none: [] }, files), tally = r => `${r.pages.length} 页，各页区域数 ${r.pages.map(p => p.regions.length).join('、')}`
const book = parts({ kind: 'flow', children: [{ ...face, ...full }, chapter(paper(columns(2)), base.body.children.filter(child => child !== ledger)), chapter(paper(region), [ledger])] })
console.log(`封面、两栏正文、通栏书单：${tally(book)}`)
console.log(`封面写在页面组件里：${tally(parts({ kind: 'use', children: base.body.children, component: { kind: 'layer', children: [{ ...face, when: '=page.first' }, { ...paper(columns(2)), when: '=!page.first' }] } }))}`)
console.log(`没有组件的海报：${tally(parts(face))}；数据为空：${tally(parts({ kind: 'use', component: paper(columns(2)), children: [prose('none')] }))}`)
if (process.argv[2]) encodeSVG(book.paint).forEach((s, i) => writeFileSync(`${process.argv[2]}/book.${i + 1}.svg`, s))

// 区域起了名字，一个名字一条内容：正文走两栏，旁注走窄栏，各自跨页。
const aside = { kind: 'use', component: paper({ kind: 'split', axis: 'x', gap: 'gutter', children: [region, region, { kind: 'region', size: 26000, name: 'side' }] }),
  children: { main: [prose('tide'), prose('wind'), prose('end')], side: [{ kind: 'text', style: 'cell', fill: 'coral', for: '=data.wind', text: '=row' }] } }
const two = heights.map(h => compose({ ...base, size: [base.size[0], h], body: aside }, data, files))
console.log(`正文走两栏、旁注走窄栏：40 种页高排成 ${[...new Set(two.map(r => r.pages.length))].sort().join('、')} 页，漏字、重字、乱序或离格 ${unsteady(two, ['ink', 'coral'])} 次`)

// 卡片只管底色、内边距和先后，标题和正文都由调用处给。区域的高度跟着内容走，缺了哪个就不占地方。
const card = { kind: 'layer', children: [{ kind: 'shape', fill: 'sand' }, { kind: 'layer', pad: [3000, 3000, 3000, 3000], children: [
  { kind: 'flow', children: [{ kind: 'region', name: 'title' }, region] }] }] }
const title = [{ kind: 'text', style: 'head', text: '=data.sections.end' }], main = [prose('end')]
const cards = compose({ ...base, components: { card }, body: { kind: 'use', component: paper(columns(2)),
  children: [{ title, main }, { title }, { main }].map(children => ({ kind: 'use', component: 'card', space: step, children })) } }, data, files)
console.log(`标题和正文都给、只给标题、只给正文的卡片：除去上下边距，高 ${cards.pages.flatMap(p => p.ops).filter(o => o.op === 'rect' && o.fill === base.colors.sand).map(o => (o.height - 6000) / step).join('、')} 行`)

// 内容为空，组件整个不出现，前后的间距也不多一份。标题越过它去跟随下一项。
const middle = extra => JSON.stringify(compose({ ...base, components: { card }, body: { kind: 'use', component: paper(columns(2)),
  children: [prose('tide'), { kind: 'text', style: 'head', keep: true, space: step, text: '=data.sections.wind' }, ...extra, prose('wind')] } }, { ...data, none: [] }, files).paint)
console.log(`中间夹一个没有内容的盒：与删掉它${middle([{ kind: 'use', component: 'card', space: step, children: { main: [prose('none')] } }]) === middle([]) ? '逐字节相同' : '不同'}`)

// 编号列表：一列序号加一个区域，首行基线对齐。序号比正文大一倍，只在第一片出现；续到下一栏的正文仍然缩进。
const listing = [...'ABCDEFGHIJKLMNOPQRSTUVWX'].map((no, i) => ({ no, text: '潮'.repeat(5 + i * 37 % 150) }))
const item = { kind: 'split', axis: 'x', tracks: 'item', align: 'baseline', children: [{ kind: 'text', style: 'mark', when: '=piece.first', text: '=args.no' }, region] }
const lists = heights.map(h => compose({ ...base, size: [base.size[0], h], components: { item }, tracks: { item: { gap: 1000, tracks: [9000, { fr: 1 }] } },
  styles: { mark: { ...base.styles.title, size: 7600, leading: 11200, fill: 'coral' }, line: { ...base.styles.body, indent: 0 } }, body: { kind: 'use', component: columns(2),
    children: [{ kind: 'use', for: '=data.listing', component: 'item', args: { no: '=row.no' }, children: [{ kind: 'text', style: 'line', text: '=row.text' }] }] } }, { listing }, files))
const amiss = lists.filter(r => {
  const signs = r.pages.flatMap((p, page) => p.ops.map(o => ({ ...o, page, left: p.regions.findLast(q => o.x >= q.x).x }))), marks = signs.filter(o => o.fill === base.colors.coral), words = signs.filter(o => o.fill === base.colors.ink)
  let at = 0
  return stray(r) || marks.length !== listing.length || words.some(o => o.x - o.left < 10000) || marks.some((mark, i) => {
    const word = words[at]
    at += listing[i].text.length
    return ['page', 'left', 'y'].some(k => mark[k] !== word[k])
  }) || at !== words.length
})
console.log(`编号列表：${listing.length} 条，40 种页高排成 ${[...new Set(lists.map(r => r.pages.length))].sort().join('、')} 页；序号漏、重、与首行不同基线，或续栏没有缩进 ${amiss.length} 次；漏字、重字、乱序或离格 ${unsteady(lists, ['ink', 'coral'])} 次`)

// 大标题、小标题、正文之间都有间距。标题不能留在栏底，连着的两个标题也不行。
const chain = Array.from({ length: 9 }, (_, i) => [{ kind: 'text', style: 'top', keep: true, space: 11200, text: 'A' }, { kind: 'text', style: 'top', keep: true, space: step, text: 'B' },
  { kind: 'text', style: 'body', space: step, text: '潮'.repeat(40 + i * 53 % 170) }]).flat()
const chained = heights.map(h => compose({ ...base, size: [base.size[0], h], styles: { ...base.styles, top: { ...base.styles.head, fill: 'coral' } }, body: { kind: 'use', component: columns(2), children: chain } }, {}, files))
const heads = chained.flatMap(r => r.pages.flatMap(p => p.regions.map(q => p.ops.filter(o => o.x >= q.x && o.x < q.x + q.w)).filter(ops => ops.length)))
console.log(`连着两级标题，40 种页高共 ${heads.length} 栏：标题留在栏底 ${heads.filter(ops => ops.reduce((a, b) => b.y > a.y ? b : a).fill === base.colors.coral).length} 次；漏字、重字、乱序或离格 ${unsteady(chained, ['ink', 'coral'])} 次`)

// 首页留给正文的地方不到一行：首页照画，正文从第二页开始。哪一页都放不下就报错，不会一直出空白页。
const tight = (when, size = 4000, children = base.body.children) => parts({ kind: 'use', children, component: { kind: 'split', axis: 'y', children: [
  { kind: 'shape', size: { fr: 1 }, when, fill: 'sea' }, { ...region, size, when }, { ...region, ...full, when: '=!page.first' }].slice(0, when ? 3 : 2) } })
const lines = r => r.pages.map(p => p.baselines.length).join('、')
console.log(`首页只剩 4000 µm 给正文：各页正文 ${lines(tight('=page.first'))} 行`)
try { tight() } catch (e) { console.log('  ✗ ' + e.message) }

// 跟随是愿望。首页剩的两行里跟不住，标题就去后面和正文在一起；后面是一张占满整页的图，哪里都跟不住，标题照排。
const sign = { kind: 'text', style: 'head', keep: true, text: '=data.sections.wind' }
console.log(`首页只剩两行给标题和正文：各页 ${lines(tight('=page.first', 2 * step, [sign, prose('wind')]))} 行`)
console.log(`标题后面是一张占满整页的图：各页 ${lines(parts({ kind: 'use', component: region, children: [sign, { kind: 'shape', h: base.size[1], fill: 'sea' }] }))} 行`)

// 写草图时排错过的几份小稿，每份都写明各页应有什么：颜色、几个字（图也算一个）、占哪几行。行从 0 数，一行十二个字，纸高按行数给。
const words = (fill, rows, more) => ({ kind: 'text', style: 'plain', fill, text: '潮'.repeat(12 * rows), ...more }), pic = (fill, rows, more) => ({ kind: 'shape', h: rows * step, fill, ...more })
const small = (rows, across, children, component = region) => { try {
  const { pages } = compose({ ...base, size: [40000 * across + base.sizes.gutter * (across - 1), rows * step], styles: { plain: { ...base.styles.body, indent: 0, align: 'start' } }, body: { kind: 'use', component, children } }, {}, files)
  const row = o => +((o.y - (o.op === 'rect' ? 0 : first)) / step).toFixed(1)
  return pages.map(({ ops }) => [...new Set(ops.map(o => o.fill))].sort().map(fill => {
    const own = ops.filter(o => o.fill === fill)
    return `${fill} ${own.length}字@${[...new Set(own.map(row))].join('/')}`
  }).join('，')).join('；')
} catch (e) { return e.code } }
const beside = (...children) => ({ kind: 'split', axis: 'x', gap: 'gutter', children }), stack = (...children) => ({ kind: 'split', axis: 'y', children })
const side = { ...region, name: 'side' }, rest = { ...region, ...full }, gap = (rows, more) => ({ kind: 'layer', size: rows * step, children: [], ...more })
const notes = { ...region, name: 'notes', size: 'auto' }, noted = (...head) => stack(...head, rest, notes), lead = stack({ ...side, size: 'auto' }, rest)
const using = (component, children, more) => ({ kind: 'use', component, children, ...more }), box = rows => ({ kind: 'layer', children: [{ kind: 'shape', fill: '#0' }, stack(words('#9', rows, { size: 'auto' }), rest)] })
// 一左一右，各一行正文，各带一条四行的注。
const pair = using(beside(region, side), { main: [words('#1', 1, { notes: [words('#2', 4, { at: '潮' })] })], side: [words('#3', 1, { notes: [words('#4', 4, { at: '潮' })] })] })
const known = [
  // 一项一项往下排
  ['一段话跨过七十一页', small(5, 1, [words('#1', 353)]), [...Array(70).fill('#1 60字@0/1/2/3/4'), '#1 36字@0/1/2'].join('；')],
  ['每页只有一行高，一段话有三行', small(1, 1, [words('#1', 3)]), '#1 12字@0；#1 12字@0；#1 12字@0'],
  ['两份内容叠在一起，长的放不下，短的也不动', small(4, 1, [words('#1', 3), { kind: 'layer', children: [words('#2', 1), words('#3', 2)] }]), '#1 36字@0/1/2；#2 12字@0，#3 24字@0/1'],
  ['一行高的盒里分两栏，段落只好两边各留一行，换一页也一样，所以不必挪', small(4, 2, [words('#1', 4), { kind: 'layer', h: step, children: [using(columns(2), [words('#2', 2)])] }]), '#1 48字@0/1，#2 24字@2'],
  ['三栏各放得下三行、两行、三行，六行的段落每栏排两行，不为第一栏多排一行就空着中间一栏', small(3, 3, [words('#1', 6)], beside(rest, stack(rest, gap(1)), rest)), '#1 72字@0/1'],
  ['后面的地方只剩三行，还要先放一行表头，段落要按两行来留', small(5, 1, [{ kind: 'flow', carry: words('#9', 1), children: [words('#1', 7)] }], stack(gap(2, { when: '=!page.first' }), rest)), '#1 36字@1/2/3，#9 12字@0；#1 24字@3/4，#9 12字@2；#1 24字@3/4，#9 12字@2'],
  ['每片开头有一行题头，首页放得下三行、以后每页两行，八行的段落从首页起就要两行两行地排', small(4, 1, [{ kind: 'flow', carry: words('#9', 1), children: [words('#1', 8)] }], stack(gap(1, { when: '=!page.first' }), rest)), '#1 24字@1/2，#9 12字@0；#1 24字@2/3，#9 12字@1；#1 24字@2/3，#9 12字@1；#1 24字@2/3，#9 12字@1'],
  ['题头从第二片才有，首页放得下三行也只放两行', small(3, 1, [{ kind: 'flow', carry: stack(words('#9', 1, { when: '=!piece.first' })), children: [words('#1', 8)] }]), '#1 24字@0/1；#1 24字@1/2，#9 12字@0；#1 24字@1/2，#9 12字@0；#1 24字@1/2，#9 12字@0'],
  // 标题跟着下一项
  ['分三栏的一项要下一项跟着，一行行收紧到跟得上', small(10, 3, [using(columns(3), [words('#1', 24)], { balance: false, keep: true }), words('#2', 5)]), '#1 288字@0/1/2/3/4/5/6/7，#2 60字@8/9'],
  ['剩下的两行里只有拆开标题才放得下，后面三行的地方只要不跟随，就去后面', small(5, 2, [pic('#1', 3), using(columns(2), [words('#2', 3, { keep: true }), pic('#3', 4)])]), '#1 1字@0；#2 36字@0/1/2，#3 1字@0'],
  // 注占掉正文的地方
  ['页眉每页带一条注，正文怎么也放不下', small(8, 1, [pic('#1', 9)], noted(words('#9', 1, { size: 'auto', notes: [words('#8', 1, { at: '潮' })] }))), 'NO_PROGRESS'],
  ['一段话和它的注正好占满一页，要跟着的图放不进来，只好先走', small(4, 2, [words('#1', 4, { keep: true, notes: [words('#2', 4, { at: '潮' })] }), using(beside(region, side), { main: [pic('#3', 4)], side: [words('#4', 1)] }, full)], noted()), '#1 48字@0/1，#2 48字@2/3；#3 1字@0，#4 12字@0'],
  ['第一栏的标题放宽了，第二栏的标题照样要跟着图', small(5, 2, [words('#1', 2, { keep: true, notes: [words('#2', 6, { at: '潮' })] }), words('#3', 1, { keep: true }), pic('#4', 2)], stack({ ...columns(2), ...full }, notes)), '#1 24字@0/1，#2 72字@2/3/4；#3 12字@0，#4 1字@1'],
  ['正文和旁注各带一条四行的注，一页放不下两条，旁注让到下一页', small(4, 2, [pair], noted()), '#1 12字@0，#2 48字@2/3；#3 12字@0，#4 48字@2/3'],
  ['首页的导语太高，让到第二页，它就不算第一处了，正文照样在首页排一份', small(7, 2, { side: [words('#9', 12)], main: [pair] }, noted(gap(3, { when: '=page.first' }), { ...side, size: 'auto' })), '#1 12字@3，#2 48字@5/6；#9 144字@0/1/2/3/4/5；#3 12字@0，#4 48字@5/6'],
  ['叠着的两份，一份要让路，另一份是不能拆的两栏，照样整块排', small(5, 2, [{ kind: 'layer', children: [pair, { kind: 'split', axis: 'x', children: [using(columns(2), [words('#5', 6)])] }] }], noted()), '#1 12字@0，#2 48字@3/4，#5 72字@0/1/2；#3 12字@0，#4 48字@3/4'],
  ['首页只剩四行，标题、正文和注要六行，第二页更宽裕，不必为了首页放宽', small(8, 1, [words('#1', 1, { keep: true }), words('#2', 2, { notes: [words('#3', 3, { at: '潮' })] })], noted(gap(4, { when: '=page.first' }))), '；#1 12字@0，#2 24字@1/2，#3 36字@5/6/7'],
  // 高度跟着内容走的区域：里面是一整块，放不下就整块去下一处
  ['导语量过高度以后，内容还在', small(4, 1, [using(lead, { side: [words('#1', 2)], main: [words('#2', 5)] })]), '#1 24字@0/1，#2 24字@2/3；#2 36字@0/1/2'],
  ['导语是一张不到一行高的图，正文仍从网格线开始', small(6, 1, [using(lead, { side: [pic('#1', 0.6)], main: [words('#2', 3)] })]), '#1 1字@0，#2 36字@1/2/3'],
  ['导语比剩下的地方高，整个去下一页', small(5, 1, [words('#1', 3), using(lead, { side: [words('#2', 3)], main: [words('#3', 2)] })]), '#1 36字@0/1/2；#2 36字@0/1/2，#3 24字@3/4'],
  ['首页题图下面放不下导语，导语去第二页，正文先排', small(5, 1, { side: [words('#2', 3)], main: [words('#3', 4)] }, stack(gap(3, { when: '=page.first' }), ...lead.children)), '#3 24字@3/4；#2 36字@0/1/2，#3 24字@3/4'],
  ['导语比一张纸高', small(5, 1, [using(lead, { side: [words('#2', 6)], main: [words('#3', 2)] })]), 'NO_PROGRESS'],
  ['导语里分两栏，内容比一张纸多', small(5, 2, [using(lead, { side: [using(columns(2), [words('#2', 12)])], main: [words('#3', 2)] })]), 'NO_PROGRESS'],
  ['同上，导语直接写在页上', small(5, 2, { side: [using(columns(2), [words('#2', 12)])], main: [words('#3', 2)] }, lead), 'NO_PROGRESS'],
  ['导语里分两栏，说了不求均衡，也取装得下的最小高度', small(5, 2, [using(lead, { side: [using(columns(2), [words('#2', 6)], { balance: false })], main: [words('#3', 4)] })]), '#2 72字@0/1/2，#3 48字@3/4'],
  ['导语是一个带题头的底色盒', small(6, 1, [using(lead, { side: [using(box(1), [words('#2', 1)])], main: [words('#3', 2)] })]), '#0 1字@0，#2 12字@1，#3 24字@2/3，#9 12字@0'],
  ['导语里分两栏，第二栏顶上占去一行，里面又有带题头的盒。一整块里的地方是有尽头的，往后看到头了只是没有，不算错', small(8, 2, [using(lead, { side: [using(beside(region, stack(gap(1), rest)), [using(box(1), [words('#2', 4)])])], main: [words('#3', 2)] })]), '#0 2字@0/1，#2 48字@1/2/3，#3 24字@4，#9 24字@0/1'],
  ['同名的两块都跟着内容走，第一块拿走全部', small(6, 1, [using(stack({ ...side, size: 'auto' }, { ...side, size: 'auto' }, rest), { side: [words('#2', 2)], main: [words('#3', 4)] })]), '#2 24字@0/1，#3 48字@2/3/4/5'],
  ['组件里套组件，外层的区域放进里层跟着内容走的区域', small(6, 1, { title: [words('#2', 2)], main: [words('#3', 4)] }, using(lead, { side: [{ ...region, name: 'title' }], main: [rest] })), '#2 24字@0/1，#3 48字@2/3/4/5'],
  ['每一片重画的题头里也有一个区域，内容只出现在第一片', small(5, 2, [using({ kind: 'flow', carry: beside({ ...region, name: 'title' }, words('#9', 1)), children: [rest] }, { title: [words('#1', 2)], main: [words('#2', 12)] })]), '#1 24字@0/1，#2 81字@2/3/4，#9 12字@0；#2 63字@1/2/3，#9 12字@0'],
  // 有一块装不下，整个组件去下一处
  ['第二栏只剩一行，放不下带题头的盒', small(6, 2, [words('#1', 2), using(box(2), [words('#2', 5)])], beside(region, stack(gap(5), rest))), '#0 1字@2，#1 24字@0/1，#2 24字@4/5，#9 24字@2/3；#0 1字@0，#2 36字@2/3/4，#9 24字@0/1'],
  ['第二栏只剩一行，放不下一边带题头的两栏', small(6, 2, [words('#1', 2), using(beside(region, stack(words('#9', 1, { size: 'auto' }), rest)), [words('#2', 9)])], beside(region, stack(gap(5), rest))), '#1 24字@0/1，#2 20字@2/3/4/5，#9 12字@2/3/4；#2 45字@0/1/2/3/4/5，#9 12字@0/1/2；#2 43字@0/1/2/3/4/5，#9 12字@0/1/2'],
  ['占满余地的盒里装不下，去下一页', small(6, 1, [words('#1', 3), { kind: 'layer', ...full, children: [{ kind: 'flow', children: [words('#2', 2), words('#4', 3)] }] }]), '#1 36字@0/1/2；#2 24字@0/1，#4 36字@2/3/4'],
  ['并排两格占满余地，有一格装不下，去下一页', small(6, 1, [words('#1', 3), { kind: 'split', axis: 'x', ...full, children: [words('#2', 2.5), words('#3', 0.5)].map(text => ({ kind: 'flow', children: [text] })) }]), '#1 36字@0/1/2；#2 30字@0/1/2/3/4，#3 6字@0'],
  ['分两栏的页里有个没有区域的组件，内容没有地方去', small(6, 2, [using({ kind: 'shape', fill: '#0' }, [words('#1', 1)])], columns(2)), 'NO_REGION'],
]
console.log(`写草图时排错过的 ${known.length} 份小稿：与应有的样子不同 ${known.filter(([, got, want]) => got !== want).map(([name, got]) => `「${name}」${got.slice(0, 60)}`).join('、') || '0 份'}`)

// 相位检查穿过组件：总页数从实参传进去，用在要先量高的标题上。
const wrong = structuredClone(design)
wrong.body.children.at(-1).args.title = '共 {page.total} 页'
check(wrong).forEach(issue => console.log('  ✗ ' + issue))

// ── 三、放大数据量 ──────────────────────────────────────────────────────
// 每段、每行都不一样，避免重复文字走缓存。
const turn = (s, i) => s.slice(i % s.length) + s.slice(0, i % s.length)
const [many, long] = [n => ({ ...data, tide: Array.from({ length: n }, (_, i) => turn(data.tide[i % 3].slice(0, -1), i) + i + '。') }), n => ({ ...data,
  books: Array.from({ length: n }, (_, i) => ({ ...data.books[i % 28], name: turn(data.books[i % 28].name, i), count: i % 900, price: 1000 + i * 37 % 8000, sum: 1000 + i * 7919 % 900000 })) })]
console.log()
for (const [name, body, grow, sizes] of [['两栏正文', { ...base.body, children: [prose('tide')] }, many, [10, 100, 1000]], ['图文夹长表格', base.body, long, [30, 300, 3000]]])
  for (const n of sizes) {
    const fed = grow(n), from = performance.now(), r = compose({ ...base, body }, fed, files), ms = performance.now() - from
    console.log(`${name}，${n} ${name[0] === '两' ? '段' : '行'}：${r.pages.length} 页，${r.pages.reduce((n, p) => n + p.ops.length, 0)} 个操作，${ms.toFixed(0)} ms，试排 ${r.stats.tries} 次`)
    await breathe()
  }
