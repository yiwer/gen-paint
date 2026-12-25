// 运行：node .scratch/kernel-review/sketch/demo.mjs [输出目录]
// 一份现行内核写不出的稿件：段落、图表与长表格同在一条双栏流里；续栏自动写「续」；页脚有总页数。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compose, check, cut, opticalMiddle } from './kernel.mjs'
import { encodeSVG, validatePaint } from '../../../src/paint.mjs'
import { preparePublication } from '../../../src/publish.mjs'

const font = f => new Uint8Array(readFileSync(new URL('../../../examples/assets/fonts/' + f, import.meta.url)))
export const files = { han: font('han.ttf'), latin: font('latin.ttf') }
const type = (size, leading, fill, more) => ({ fonts: ['latin', 'han'], language: 'zh-Hans', size, leading, fill, ...more })

export const design = {
  size: [170000, 240000],
  grid: { step: 5600, base: 3900 },
  sizes: { margin: 14000, gutter: 7000 },
  colors: { ink: '#1b2a2f', sea: '#0c4a56', foam: '#dbe9e6', sand: '#f3ecdf', coral: '#e2572b', quiet: '#6c7a7c', white: '#ffffff' },
  // 一组列轨只声明一次，表头、明细、小计共用。
  tracks: { ledger: { gap: 1500, tracks: [{ fr: 1 }, 8000, 11500, 14500] } },
  styles: {
    title: type(13500, 18000, 'white'),
    deck: type(4000, 7000, 'foam'),
    body: type(3200, 5600, 'ink', { align: 'justify', indent: 2 }),
    head: type(4600, 5600, 'sea'),
    cell: type(2700, 5600, 'ink'),
    label: type(2500, 5600, 'sea'),
    note: type(2500, 5600, 'quiet'),
    badge: type(3300, 5000, 'white'),
  },

  // 整份文件就是一次 use：把内容灌进带区域的组件。一页放不下就再铺一页，balance 让末页两栏均衡。
  body: { kind: 'use', balance: true, component: { kind: 'split', axis: 'y', children: [
    { kind: 'layer', size: 'auto', when: '=page.first', pad: [17000, 'margin', 11000, 'margin'], children: [
      { kind: 'shape', fill: 'sea' },
      { kind: 'flow', gap: 2500, children: [
        { kind: 'text', style: 'title', text: '=data.title' },
        { kind: 'text', style: 'deck', text: '=data.deck' } ] } ] },
    { kind: 'layer', size: 18000, when: '=!page.first', pad: [8000, 'margin', 0, 'margin'], children: [
      { kind: 'layer', children: [
        { kind: 'text', style: 'label', text: '=data.title' },
        { kind: 'shape', h: 200, anchor: ['start', 'bottom'], fill: 'sea' } ] } ] },
    { kind: 'layer', size: { fr: 1 }, pad: [8400, 'margin', 4000, 'margin'], children: [
      { kind: 'split', axis: 'x', gap: 'gutter', children: [{ kind: 'region' }, { kind: 'region' }] } ] },
    { kind: 'layer', size: 14000, pad: [0, 'margin', 5000, 'margin'], children: [
      { kind: 'split', axis: 'x', children: [
        { kind: 'text', style: 'note', text: '=data.issue' },
        { kind: 'text', style: 'note', align: 'end', text: '第 {page.number} 页，共 {page.total} 页' } ] } ] } ] },
  children: [
    { kind: 'text', style: 'head', keep: true, text: '=data.sections.tide' },
    { kind: 'text', style: 'body', for: '=data.tide', text: '=row' },
    { kind: 'flow', space: 5600, children: [
      { kind: 'layer', h: 39200, pad: [3000, 3000, 0, 3000], children: [
        { kind: 'shape', fill: 'sand' },
        { kind: 'split', axis: 'x', gap: 1800, children: [
          { kind: 'layer', for: '=data.days', children: [
            { kind: 'shape', h: { ratio: '=row.share' }, anchor: ['start', 'bottom'], fill: '=row.color' } ] } ] } ] },
      { kind: 'split', axis: 'x', gap: 1800, align: 'middle', space: 0, children: [
        { kind: 'layer', size: 5000, h: 5000, children: [
          { kind: 'shape', form: 'circle', fill: 'coral' },
          { kind: 'text', style: 'badge', align: 'center', text: '1' } ] },
        { kind: 'text', style: 'note', text: '=data.caption' } ] } ] },
    { kind: 'text', style: 'head', keep: true, space: 5600, text: '=data.sections.wind' },
    { kind: 'text', style: 'body', for: '=data.wind', text: '=row' },
    // 表格只是带 carry 的流。carry 在每一片开头重画，并能读到自己是第几片。
    { kind: 'flow', space: 5600,
      carry: { kind: 'layer', children: [
        { kind: 'shape', fill: 'foam' },
        { kind: 'shape', h: 300, fill: 'sea' },
        { kind: 'flow', children: [
          { kind: 'split', axis: 'x', children: [
            { kind: 'text', style: 'label', text: '=data.ledger' },
            { kind: 'text', style: 'label', align: 'end', size: 16000, when: '=!piece.first', text: '续 {piece.index}' } ] },
          { kind: 'split', axis: 'x', tracks: 'ledger', align: 'baseline', children: [
            { kind: 'text', style: 'note', text: '书名' },
            { kind: 'text', style: 'note', align: 'end', text: '册' },
            { kind: 'text', style: 'note', align: 'end', text: '单价' },
            { kind: 'text', style: 'note', align: 'end', text: '小计' } ] } ] } ] },
      children: [
        { kind: 'layer', for: '=data.books', children: [
          { kind: 'shape', h: 100, anchor: ['start', 'bottom'], fill: 'foam' },
          { kind: 'split', axis: 'x', tracks: 'ledger', align: 'baseline', children: [
            { kind: 'text', style: 'cell', text: '=row.name' },
            { kind: 'text', style: 'cell', align: 'end', text: '=row.count' },
            { kind: 'text', style: 'cell', align: 'end', text: '{row.price|money}' },
            { kind: 'text', style: 'cell', align: 'end', text: '{row.sum|money}' } ] } ] },
        { kind: 'layer', children: [
          { kind: 'shape', fill: 'foam' },
          { kind: 'split', axis: 'x', tracks: 'ledger', align: 'baseline', children: [
            { kind: 'text', style: 'label', text: '合计' },
            { kind: 'text', style: 'label', align: 'end', text: '=data.total.count' },
            { kind: 'text', style: 'label', align: 'end', span: 2, text: '{data.total.sum|money}' } ] } ] } ] },
    { kind: 'text', style: 'head', keep: true, space: 5600, text: '=data.sections.end' },
    { kind: 'text', style: 'body', for: '=data.end', text: '=row' } ] },
}

const names = `潮间带观察手记 灯塔看守人 海图与误差 北岸的风 岛屿植物志 船歌十二首 纸的历史 海港夜话 云的分类 沙丘之下 旧航线 贝类图谱
  浪高与周期 季风来信 岩石上的邮局 远洋笔记 雾中的钟声 海鸟的方向 长长的海岸 码头工人 水手的结 月亮与水位 深海的光 南方的雨季 沉船地图 风暴过后 一座桥的诞生 渡口`.split(/\s+/)
const books = names.map((name, i) => { const count = 3 + i * 7 % 11, price = 2800 + i * 1370 % 6900; return { name, count, price, sum: count * price } })
const level = [38, 52, 71, 64, 90, 100, 83]
export const data = {
  title: '潮水退去以后', deck: '海边书店七月到书与读者观察', issue: '海边书店 · 七月号', ledger: '七月到书清单',
  sections: { tide: '退潮时刻', wind: '风从书架来', end: '写在月底' },
  caption: '七天的到店人数，以周六为最高。',
  days: level.map(v => ({ share: v / 100, color: v === 100 ? 'coral' : 'sea' })),
  tide: [
    '七月的第一个星期，海水在上午十点退到最远处。读者沿着木板路走进来，鞋底带着沙，手里拿着没有写完的明信片。我们把靠窗的长桌空出来，让他们先坐下，再慢慢决定要不要看书。',
    '这个月的到店人数比六月多了三成。多数人停留不到二十分钟，却有四分之一的人在离开以后又折返，说刚才翻过的那一页还没有读完。书店的意义大概就在这里：它允许人改变主意。',
    '我们记录了七天里每天的到店人数。周三下雨，人最少；周六晴，人最多。数字本身并不说明什么，但它们让值班的人知道，哪一天应该多准备一些水，哪一天可以早一点关灯。' ],
  wind: [
    '本月新到的书以海洋与航行为主。选书的标准很简单：读完以后，会不会想走到窗边看一眼天气。符合这一条的书并不多，因此清单也不长，每一本都由店员先读过。',
    '价格按到货单记录，册数为实际入库数量。清单会随着版面自动换栏、换页，表头在每一片重新出现，列的位置始终一致。' ],
  end: [
    '月底盘点的那天，风向转了。有人把一本读到一半的书留在长桌上，夹着船票。我们没有把它放回书架，只在旁边立了一张纸条：请继续。',
    '八月的到书已经在路上。如果您有想读而找不到的书，请写在门口的本子上，我们会在下一次潮水退去之前答复。' ],
  books, total: { count: books.reduce((n, b) => n + b.count, 0), sum: books.reduce((n, b) => n + b.sum, 0) },
}

// 正文与表格明细都用墨色，标题、表头和页脚用别的颜色，所以墨色字形的先后就是阅读顺序。
export const reading = (r, fill = 'ink') => r.pages.flatMap(p => p.ops).filter(o => o.op === 'outline' && o.fill === design.colors[fill]).map(o => JSON.stringify(r.paint.outlines[o.ref])).join()

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())) {
  const started = performance.now(), { paint, pages } = compose(design, data, files), ms = performance.now() - started
  validatePaint(paint)
  const svg = encodeSVG(paint), dir = process.argv[2]
  if (dir) {
    mkdirSync(dir, { recursive: true })
    svg.forEach((s, i) => writeFileSync(`${dir}/sketch.${i + 1}.svg`, s))
    // 参考线视图：基线网格、栏边与表格列轨。它们都由切分与度量得到，稿件里没有一条手写坐标。
    const [page] = pages, { step, base } = design.grid, lines = []
    const mark = (x1, y1, x2, y2, color, w) => lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}"/>`)
    for (const { x, y, w, h } of page.regions) {
      for (let b = y + base; b < y + h; b += step) mark(x, b, x + w, b, '#e2572b', 110)
      for (const e of [x, x + w]) mark(e, 0, e, design.size[1], '#1f7fd1', 180)
    }
    const { x, y, w, h } = page.regions[1], { tracks, gap } = design.tracks.ledger
    for (const [from, to] of cut(w, tracks, gap)) mark(x + from, y + 34000, x + from, y + h, '#9b3fb5', 140), mark(x + to, y + 34000, x + to, y + h, '#9b3fb5', 140)
    writeFileSync(`${dir}/guides.svg`, svg[0].replace('</svg>', lines.join('') + '</svg>'))
  }
  console.log(`${pages.length} 页，${pages.reduce((n, p) => n + p.ops.length, 0)} 个操作，含塑形 ${ms.toFixed(0)} ms，Paint 通过现行校验`)

  // 跨栏基线：流里的每条基线都应落在同一组网格线上，且不越出区域。
  const { step, base } = design.grid
  const stray = pages => pages.flatMap(p => p.baselines.filter(([, y]) => {
    const { y: top, h } = p.regions[0]
    return (y - top - base) % step || y < top || y > top + h
  }))
  console.log(`正文区共 ${pages.reduce((n, p) => n + p.baselines.length, 0)} 条基线，偏离网格 ${stray(pages).length} 条`)

  // 徽章：数字的墨迹中心与圆心。稿件只写「居中」，系数由字体文件给出。
  const ops = pages[0].ops, at = ops.findIndex(o => o.op === 'circle'), digit = ops[at + 1], ys = paint.outlines[digit.ref].flatMap(c => c.slice(1).filter((_, i) => i % 2))
  console.log(`徽章数字的墨迹中心与圆心相差 ${Math.abs(digit.y + (Math.min(...ys) + Math.max(...ys)) / 2 - ops[at].cy)} µm`)

  // 换 40 种页高：字和先后都不变，每条明细恰好出现一次，基线始终在网格上。
  const sizes = Array.from({ length: 40 }, (_, i) => 120000 + i * 5000), seen = new Set(), text = reading({ paint, pages })
  const broken = sizes.filter(h => {
    const r = compose({ ...design, size: [design.size[0], h] }, data, files)
    seen.add(r.pages.length)
    return reading(r) !== text || r.pages.flatMap(p => p.ops).filter(o => o.height === 100).length !== books.length || stray(r.pages).length
  })
  console.log(`40 种页高排成 ${[...seen].sort((a, b) => a - b).join('、')} 页，漏字、重字、乱序、漏行或离格 ${broken.length} 次`)

  // 网格分页不需要单独的布局：格子就是区域，卡片是占满区域的内容。与现行 grid 布局逐个矩形对照。
  const cards = Array.from({ length: 17 }, (_, i) => ({ id: 'k' + i })), [W, H, gap] = [210000, 297000, 6000]
  const rects = paint => { const flat = ops => ops.flatMap(o => o.ops ? flat(o.ops) : [o]); return JSON.stringify(paint.pages.map(p => flat(p.ops).map(o => [o.x, o.y, o.width, o.height]))) }
  const derived = compose({ ...design, size: [W, H], body: { kind: 'use',
    component: { kind: 'layer', pad: [23000, 12000, 22000, 12000], children: [
      { kind: 'split', axis: 'y', gap, children: [
        { kind: 'split', axis: 'x', for: [0, 1], size: { fr: 1 }, gap, children: [{ kind: 'region', for: [0, 1, 2] }] } ] } ] },
    children: [{ kind: 'layer', for: '=data.cards', size: { fr: 1 }, children: [{ kind: 'shape', fill: 'sand' }] }] } }, { cards }, files)
  const cel = cel => ({ cel }), current = preparePublication({ version: 'design/0.7', expression: 'cel-core/0.3', resources: {},
    schema: { version: 'types/0.2', root: { record: { cards: { list: { record: { id: 'string' } }, max: 60 } } } },
    outputs: [{ id: 'o', width: W, height: H, repeat: { list: cel('root.cards'), as: 'card', key: cel('card.id') },
      layout: { kind: 'grid', columns: 3, rows: 2, padding: [12000, 23000, 12000, 22000], gap: [gap, gap] },
      body: { kind: 'rect', id: 'r', x: 0, y: 0, width: cel('box.width'), height: cel('box.height'), fill: '#f3ecdf' } }] }, {}).compose({ cards })
  console.log(`网格分页：17 张卡片排成 ${derived.pages.length} 页，与现行 grid 布局的矩形${rects(derived.paint) === rects(current.paint) ? '逐个相同' : '不同'}`)

  // 切分：3 栏与 6 栏的公共边。
  let split = 0
  for (let l = 1000; l < 1400; l++) { const a = cut(l, Array(3).fill({ fr: 1 }), 8), b = cut(l, Array(6).fill({ fr: 1 }), 8); if (a.some(([s, e], i) => s !== b[2 * i][0] || e !== b[2 * i + 1][1])) split++ }
  console.log(`400 种宽度里，3 栏与 6 栏公共边不重合 ${split} 次`)
  console.log('光学中线（字号的倍数）', Object.fromEntries(Object.entries(files).map(([k, b]) => [k, opticalMiddle(b)])))

  // 相位检查：把同一个值放到不同位置，成立与否由「可知」和「要用」决定。
  const wrong = structuredClone(design)
  wrong.body.children[1].text = '本刊共 {page.total} 页'
  wrong.body.component.children[2].when = '=page.total'
  wrong.body.children[5].children[0].when = '=piece.first'
  check(wrong).forEach(i => console.log('  ✗ ' + i))
}
