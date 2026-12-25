// 运行：node .scratch/kernel-review/sketch/fuzz.mjs [种子] [秒数]
// 随机编稿，再从字形反查排版规则。标题、正文、图块、分栏、一边高一边矮的栏、旁注、导语、底色盒、编号列表、表格、每片重画题头的一组、上下摞的、叠着的、脚注和空内容随意嵌套。
import { pathBounds } from '../../../src/path.mjs'
import { validatePaint } from '../../../src/paint.mjs'
import { compose } from './kernel.mjs'
import { design as base, files } from './demo.mjs'
import { breathe, columns, first, full, random, region, step } from './parts.mjs'

const seed = +process.argv[2] || 1, seconds = +process.argv[3] || 20, pick = random(seed)
const many = (n, make) => Array.from({ length: n }, make), one = list => list[pick(list.length)]
const styles = { ...base.styles, body: { ...base.styles.body, indent: 0 }, head: { ...base.styles.head, size: 3600 }, foot: { ...base.styles.note, leading: 4000 }, big: { ...base.styles.title, size: 7600, leading: 13000 } }

// 导语的高度跟着内容走，有多少排多少，总在一处；正文用余下的地方。
const lead = { ...region, name: 'side', size: 'auto' }, under = head => ({ kind: 'split', axis: 'y', children: [head, { ...region, ...full }] })

// ── 编稿 ────────────────────────────────────────────────────────────────
// 每段文字用一种独有的颜色。排完以后按颜色收回字形，就知道它在哪一页、断成了几行。
function draft() {
  const texts = new Map(), follows = [], level = [], whole = [], tint = () => '#' + (0x100000 + texts.size).toString(16)
  const pad = pick(2) ? step : 1000 + pick(6000)                                       // 边距不是整行时，盒里的字不会落在页的网格上
  let mark = 0
  // kind：可以分到几处的段落、只能整块放的、每一片都重画的、每一页都有的、不一定出现的占位图。
  const write = (style, most, kind = '整块', more) => {
    const fill = tint(), notes = many(kind[0] === '重' || kind[0] === '每' || style === 'big' || pick(4) ? 0 : 1 + pick(2), () => ({ kind: 'text', style: 'foot', at: `〔${++mark}〕` }))
    const text = '潮'.repeat(1 + pick(most)) + notes.map(note => note.at + '潮'.repeat(1 + pick(30))).join('')
    texts.set(fill, { text, kind, notes, grid: style !== 'big' })
    for (const note of notes) texts.set(note.fill = tint(), { text: note.text = note.at + '潮'.repeat(1 + pick(60)), kind: '整块', notes: [] })
    return { kind: 'text', style, fill, text, notes, ...more }
  }
  // 占去顶上几行的图：一直占着，只在首页，或者只在第一片。
  const plate = most => { const fill = tint(); texts.set(fill, { text: '图', kind: '占位', notes: [] }); return { kind: 'shape', fill, size: step * (1 + pick(most)), when: one([undefined, '=page.first', '=piece.first']) } }
  // 一列内容，可以是空的。标了 keep 的一项要和后面第一个不空的项在一起，连着的几项是一串。
  // spot 记下一段文字在第几层区域里，它前面连着哪些。head 是每一片最前面重画的，总算连着；lead 是外面那一串，排到外面才知道。
  const list = (w, depth, most = 4, head = []) => {
    const blocks = many(pick(most), () => block(w, depth)), lead = []
    let chain = [head, lead]
    blocks.forEach(({ node, fills, lead: inner }, i) => {
      if (!fills.length) return
      const next = blocks.slice(i + 1).find(b => b.fills.length)
      for (const fill of fills) texts.get(fill).spot ??= { depth, chain }
      inner?.push(chain)
      chain = [...chain, fills]
      if (node.keep && !node.size && next) follows.push({ depth, fills, next: next.fills, chain })
      else chain = [head]
    })
    return { blocks, nodes: blocks.map(b => b.node), fills: blocks.flatMap(b => b.fills), lead }
  }
  // 一块内容：节点，加上里面各段文字的颜色。宽度一路往下传，免得切得太窄。
  function block(w, depth) {
    const space = one([0, 0, step, 7000, 2 * step])
    const text = (style, most, kind, keep) => { const node = write(style, most, kind, { space, keep }); return { node, fills: [node.fill] } }
    const use = (component, main, side, own = []) => ({ fills: main.fills.length + (side?.fills.length ?? 0) ? [...own, ...main.fills, ...side?.fills ?? []] : [],
      node: { kind: 'use', component, space, balance: one([undefined, true, false]), ...(pick(8) ? {} : full), children: side ? { main: main.nodes, side: side.nodes } : main.nodes } })
    const plain = [
      () => text('body', 150, '段落'), () => text('body', 150, '段落'), () => text('body', 90, '段落', true), () => text('head', 12, '段落', true),
      () => { const fill = tint(); texts.set(fill, { text: '图', kind: '整块', notes: [] }); return { fills: [fill], node: { kind: 'shape', h: 3000 + pick(Math.min(30000, H / 2)), fill, space } } },
      () => ({ fills: [], node: { kind: 'text', style: 'body', space, text: '潮', for: [] } }) ]
    const nested = [
      () => {
        // 一个盒里叠着两份内容，一份靠左，一份靠右，各排各的。有一份放不下，两份都不该动。
        const half = Math.floor(w / 2), sides = [[0, half, 0, 0], [0, 0, 0, half + 10000]].map(pad => ({ kind: 'layer', pad, children: [write('body', 90, '段落')] }))
        return { fills: sides.map(side => side.children[0].fill), node: { kind: 'layer', space, children: sides } }
      },
      () => { const n = 2 + pick(2); return use(columns(n), list(w / n - 5000, depth + 1)) },
      () => use({ kind: 'split', axis: 'x', gap: 'gutter', children: [{ ...region, size: { fr: 3 } }, { ...region, name: 'side', size: { fr: 2 } }] }, list(w * .6 - 5000, depth + 1), list(w * .4 - 5000, depth + 1)),
      () => {
        const side = list(w - 5000, depth + 1, 3), main = list(w - 5000, depth + 1)
        whole.push({ depth: depth + 1, fills: side.fills })
        return use(under(lead), main, side)
      },
      () => {
        // 两栏一边高一边矮：矮的一边顶上有一行题头，或者先占去一块。
        const top = pick(2) ? write('label', 4, '重画', { size: 'auto' }) : plate(6), short = under(top)
        return use({ kind: 'split', axis: 'x', gap: 'gutter', children: pick(2) ? [region, short] : [short, region] }, list(w / 2 - 5000, depth + 1), undefined, [top.fill])
      },
      () => {
        // 一组内容，题头每一片都重画。它不是区域，里面的几项和外面的在同一处。
        const head = write('label', 4, '重画'), { fills, nodes, lead } = list(w, depth, 4, [head.fill])
        return { fills: fills.length ? [head.fill, ...fills] : [], lead, node: { kind: 'flow', space, carry: head, children: nodes } }
      },
      () => {
        // 上下摞着的两段，不能拆开。
        const pair = [write('head', 12), write('body', 60)]
        return { fills: pair.map(node => node.fill), node: { kind: 'split', axis: 'y', space, children: pair } }
      },
      () => {
        const no = write('big', 1, '整块', { when: '=piece.first' }), align = one(['top', 'baseline']), main = list(w - 12000, depth + 1)
        if (align === 'baseline' && main.fills.length) level.push([no.fill, main.blocks.find(b => b.fills.length).fills])
        const item = use({ kind: 'split', axis: 'x', tracks: 'item', align, children: [no, region] }, main, undefined, [no.fill])
        return { ...item, node: { ...item.node, size: undefined } }                      // 占满余地就没有对齐可言
      },
      () => {
        const title = write('head', 6, '重画', { size: 'auto' }), inner = pick(2) ? region : columns(2)
        return use({ kind: 'layer', children: [{ kind: 'shape', fill: 'sand' }, { kind: 'layer', pad: [pad, pad, pad, pad], children: [{ kind: 'split', axis: 'y', children: [title, { ...inner, ...full }] }] }] },
          list((inner === region ? w : w / 2) - 2 * pad - 5000, depth + 1), undefined, [title.fill])
      },
      () => {
        const head = write('label', 4, '重画'), rows = many(pick(9), () => [write('cell', 14), write('cell', 5)])
        return { fills: rows.length ? [head, ...rows.flat()].map(cell => cell.fill) : [], node: { kind: 'flow', space, carry: head, children: rows.map(children => ({ kind: 'split', axis: 'x', align: 'baseline', children })) } }
      } ]
    const made = one(depth > 1 || w < 45000 ? plain : [...plain, ...nested])()
    if (!pick(6) && made.fills.length) made.node.keep = true                                // 图块、盒和表格也可以要求下一项跟着
    return made
  }
  const n = 1 + pick(3), W = n * 60000 + pick(60000), H = pick(4) ? 60000 + pick(200) * 1000 : 30000 + pick(30) * 1000, margin = 6000, opening = pick(3) ? 0 : pick(Math.max(1, H - 2 * margin - 30000))
  const foot = { kind: 'region', name: 'notes', size: 'auto', carry: { kind: 'layer', h: pick(3) * 1800, children: [{ kind: 'shape', w: 8000, h: 200, anchor: ['start', 'middle'], fill: 'quiet' }] } }
  // 注区整页共用，或者每栏各有。首页上方可能有一块题图，占去一部分地方。有的页各栏不一样高。
  const lanes = many(n, () => region), plates = pick(4) || H - 2 * margin - opening < 9 * step ? [] : [plate(5)]
  for (const node of plates) lanes[pick(n)] = under(node)
  const inside = pick(2) ? { kind: 'split', axis: 'y', children: [{ ...columns(n), children: lanes, ...full }, foot] }
    : { ...columns(n), children: lanes.map(lane => ({ kind: 'split', axis: 'y', children: [{ ...lane, ...full }, foot] })) }
  // 有的页在各栏上面还有整页宽的导语。可以直接写在页上，也可以套在另一个组件里，排出来一样。
  const side = pick(4) ? list(0, 0, 1) : list(W - 2 * margin - 5000, 0, 3)
  whole.push({ depth: 0, fills: side.fills })
  const body = pick(2) ? [lead, { ...inside, ...full }] : [{ kind: 'use', ...full, component: under(lead), children: { side: [{ ...region, name: 'side' }], main: [{ ...inside, ...full }] } }]
  // 有的页眉带一条注。页眉每页都画，注也每页都要有。
  const bar = pick(3) ? [] : [write('label', 4, '每页', { size: 'auto' })]
  for (const head of bar) {
    head.notes = [{ kind: 'text', style: 'foot', at: '潮', fill: tint(), text: '潮'.repeat(1 + pick(60)) }]
    texts.set(head.notes[0].fill, { text: head.notes[0].text, kind: '每页', notes: [], home: 'notes' })
  }
  const component = { kind: 'layer', pad: [margin, margin, margin, margin], children: [{ kind: 'split', axis: 'y', children: [
    { kind: 'shape', size: opening, when: opening ? '=page.first' : '=!page', fill: 'foam' }, ...bar, ...body] }] }
  const { blocks, nodes, fills } = list((W - 2 * margin) / n - 5000, 0, 9)
  return { texts, follows, level, whole, threads: { main: blocks, side: side.blocks }, fills: new Set([...fills, ...side.fills, ...plates.map(node => node.fill), ...bar.flatMap(head => [head.fill, head.notes[0].fill])]), marks: mark, H, opening, aligned: pad === step,
    design: { ...base, size: [W, H], styles, tracks: { item: { gap: 1000, tracks: [11000, { fr: 1 }] } }, body: { kind: 'use', balance: !!pick(2), component, children: { main: nodes, side: side.nodes } } } }
}

// ── 反查 ────────────────────────────────────────────────────────────────
function inspect({ texts, follows, level, whole, threads, fills, aligned }, r) {
  const wrong = [], rows = new Map([...fills].flatMap(fill => [fill, ...texts.get(fill).notes.map(note => note.fill)]).map(fill => [fill, []]))
  // 从所在区域的最上面到这一行为止，只有连着跟随的那一串。成组的规则只许在这种地方放宽。
  const topmost = (row, { depth, chain }) => ![...rows].some(([fill, own]) => !chain.flat(Infinity).includes(fill) && own.some(q => q.path[depth] === row.path[depth] && q.y < row.y))
  let drawn = 0
  const boxes = {}, ink = o => o.ref ? boxes[o.ref] ??= pathBounds({ commands: r.paint.outlines[o.ref] }) : [0, 0, o.width, o.height]
  r.pages.forEach((p, page) => {
    const all = []
    for (const o of p.ops) {
      const own = rows.get(o.fill), last = own?.at(-1)
      if (!own) continue
      const [left, top, right, bottom] = ink(o).map((v, i) => v + (i % 2 ? o.y : o.x))
      // 同一行的字挨着往右排；换页、换行、跳到旁边一栏，都算新的一行。
      if (o.ref && last?.page === page && last.y === o.y && left > last.right && left - last.right < 5000) { Object.assign(last, { right, top: Math.min(top, last.top), bottom: Math.max(bottom, last.bottom), n: last.n + 1 }); continue }
      const dot = o.ref ? o.y : o.y + 1                                                // 字的 y 是基线，图块的是顶边，往里挪一点才算在自己的区域里
      const here = q => o.x > q.x - 2000 && o.x < q.x + q.w && dot > q.y && dot <= q.y + q.h, path = list => { const q = list.findLast(here); return q ? [q, ...path(q.inside ?? [])] : [] }
      const row = { page, y: o.y, n: 1, left, right, top, bottom, at: p.regions.findLastIndex(here), path: path(p.regions), drawn: drawn++, every: ['每页', '占位'].includes(texts.get(o.fill).kind) }
      own.push(row)
      all.push(row)
    }
    if (page && all.every(row => row.every)) wrong.push(`第 ${page + 1} 页空白`)
    if (all.some((a, i) => all.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))) wrong.push(`第 ${page + 1} 页有字叠在一起`)
  })
  for (const [fill, own] of rows) {
    const { text, kind, notes, grid, spot, home } = texts.get(fill), n = own.reduce((sum, row) => sum + row.n, 0)
    if (kind === '占位') continue
    // 页眉不在区域里，它的注在这一页的第一个注区里。
    if (kind === '每页') {
      if (r.pages.some((p, page) => { const mine = own.filter(row => row.page === page); return mine.reduce((sum, row) => sum + row.n, 0) !== text.length || mine.some(row => row.at !== p.regions.findIndex(q => q.name === home)) })) wrong.push(`${home ? '页眉的注' : '页眉'} ${fill} 不是每页一份`)
      continue
    }
    if (kind === '重画' ? !n || n % text.length : n !== text.length) wrong.push(`${kind} ${fill} 应有 ${text.length} 字，实有 ${n}`)
    if (own.some(row => row.at < 0)) wrong.push(`${fill} 落在区域外面`)
    else if (aligned && grid && own.some(row => (row.y - r.pages[row.page].regions[row.at].y - first) % step)) wrong.push(`${fill} 有一行不在网格上`)
    const parts = own.reduce((parts, row, i) => { const last = own[i - 1]; if (last && last.page === row.page && last.at === row.at && last.y < row.y) parts.at(-1).push(row); else parts.push([row]); return parts }, [])
    if (kind === '整块' && parts.length !== 1) wrong.push(`${fill} 不该拆开`)
    // 段落在每一处至少两行。哪里都排不成才可以不守，那一处总是在区域的最上面：要么它自己只留了一行，要么它把最后一行推给了下一处。
    if (kind === '段落') parts.forEach((part, i) => {
      if (i < parts.length - 1 && (part.length < 2 || i === parts.length - 2 && parts[i + 1].length < 2)) topmost(part[0], spot) ? sum.落单++ : wrong.push(`${fill} 有一处只剩一行`)
    })
    // 注和注号要在同一页，并且落在注号后面的第一个注区。
    for (const note of notes) {
      let seen = 0
      const row = own.find(row => (seen += row.n) > text.indexOf(note.at)), home = row && r.pages[row.page].regions.findIndex((q, i) => i > row.at && q.name === 'notes')
      if (rows.get(note.fill).some(line => line.page !== row?.page || line.at !== home)) wrong.push(`注 ${note.at} 放错了地方`)
    }
  }
  // 下一项可能是几栏并排的，只要其中有一段的开头在同一个区域里、紧接在这一项下面，就算跟住了。哪里都跟不住才可以不跟。
  for (const { depth, fills: mine, next, chain } of follows) if (rows.has(mine[0])) {
    const from = mine.flatMap(fill => rows.get(fill)).reduce((a, b) => b.drawn > a.drawn ? b : a)
    if (next.some(b => { const [to] = rows.get(b); return to && to.path[depth] === from.path[depth] && to.y > from.y })) sum.跟住++
    else if (topmost(from, { depth, chain })) sum.跟不住++
    else wrong.push(`${mine[0]} 没有跟着下一项`)
  }
  // 序号和列表的第一行同一条基线。图块没有字，它的基线就是底边。
  for (const [no, next] of level) if (rows.has(no)) {
    const [a] = rows.get(no)
    if (!next.some(b => { const [to] = rows.get(b); return to && to.page === a?.page && a.y === (texts.get(b).text === '图' ? to.bottom : to.y) })) wrong.push(`序号 ${no} 没有对着第一行`)
  }
  // 高度跟着内容走的区域，里面的内容都在同一处。
  for (const { depth, fills } of whole) if (new Set(fills.flatMap(fill => rows.get(fill) ?? []).map(row => row.path[depth])).size > 1) wrong.push(`导语 ${fills[0]} 分在了几处`)
  // 最外层各项的先后：前一项的最后一行不能排到后一项的第一行后面。
  const place = row => row.page * 1e9 + row.at * 1e7 + row.y
  for (const blocks of Object.values(threads)) {
    const spans = blocks.filter(b => b.fills.length).map(b => b.fills.flatMap(fill => rows.get(fill).map(place)))
    if (spans.some((span, i) => i && Math.max(...spans[i - 1]) > Math.min(...span))) wrong.push('先后颠倒')
  }
  return wrong
}

// 第一页除了每页都有的，什么也没排。
const bare = (d, r) => !r.pages[0].ops.some(o => d.texts.has(o.fill) && !['每页', '占位'].includes(d.texts.get(o.fill).kind))

const deep = regions => regions.flatMap(q => [q, ...deep(q.inside ?? [])]), sum = { 份: 0, 页: 0, 字: 0, 注: 0, 跟住: 0, 跟不住: 0, 落单: 0, 导语: 0, 放不下: 0, 错: 0 }, faults = {}
let most = 0, slowest = 0
for (const until = performance.now() + seconds * 1000; performance.now() < until && sum.错 < 5;) {
  const d = draft(), from = performance.now(), [W] = d.design.size, lead = { side: d.threads.side.map(({ node }) => node) }
  let wrong = [], r
  // 换一种纸，或者只排其中一部分。纸太矮，连页面组件自己都铺不下，报的是 OVERFLOW。
  const fits = more => { try { return compose({ ...d.design, ...more }, {}, files) } catch (e) { if (!['NO_PROGRESS', 'OVERFLOW'].includes(e.code)) wrong.push(e.stack) } }
  const alone = (children, H = d.H) => fits({ size: [W, H], body: { ...d.design.body, balance: false, children } })
  sum.份++
  try {
    r = compose(d.design, {}, files)
    slowest = Math.max(slowest, performance.now() - from)
    most = Math.max(most, r.stats.tries)
    sum.页 += r.pages.length
    sum.字 += r.pages.reduce((n, p) => n + p.ops.filter(o => o.op === 'outline').length, 0)
    sum.注 += d.marks
    wrong = inspect(d, r)
    // 首页留的地方太小，可以空着。可是打头的一项单独放时排得进首页，它就该在那里。
    const head = d.threads.main.find(b => b.fills.length)
    if (bare(d, r) && [lead, head && !head.node.keep && { main: [head.node] }].some(children => { const r = children && alone(children); return r && !bare(d, r) })) wrong.push('第 1 页不该空着')
    if (sum.份 % 10 === 0) validatePaint(r.paint)
  } catch (e) {
    sum.放不下++
    ;(faults[e.code ?? e.message] ??= []).push(d.H)
    if (e.code !== 'NO_PROGRESS') wrong = [e.stack]
    // 真放不下，就总有一项单独放也排不下（整页的导语是一整块，算一项），换成更矮的纸也一样排不下。不是这样，就是引擎的错。
    const items = [...d.threads.main.map(({ node }) => ({ main: [node] })), lead]
    if (e.code === 'NO_PROGRESS' && items.every(item => alone(item))) wrong = ['每一项单独都排得下']
    if (e.code === 'NO_PROGRESS' && [.9, .8, .7, .6].some(part => fits({ size: [W, Math.floor(d.H * part)] }))) wrong.push('更矮的纸倒排得下')
  }
  // 整页的导语是一整块。在一米高的纸上量出它要多高，纸比这多 1 µm 就放得下，少 1 µm 就放不下。
  const tall = 1e6, high = d.threads.side.some(b => b.fills.length) && alone(lead, tall)
  if (high) {
    const need = tall - Math.min(...deep(high.pages[0].regions).filter(q => q.name === 'main' && q.h > tall / 2).map(q => q.h))
    const [more, less] = [1, -1].map(off => { const r = alone(lead, need + off); return !!r && !bare(d, r) })
    sum.导语++
    if (!more || less) wrong.push(`导语量出来要 ${need} µm，${more ? '再矮一点也放得下' : '这么高却放不下'}`)
  }
  if (wrong.length) { sum.错++; console.log(`第 ${sum.份} 份，页高 ${d.H}：${wrong.slice(0, 3).join('；')}`) }
  await breathe()
}
console.log(`种子 ${seed}：${Object.entries(sum).map(([k, n]) => k + ' ' + n).join('，')}；一份最多试排 ${most} 次，最慢 ${slowest.toFixed(0)} ms`)
for (const [code, heights] of Object.entries(faults)) console.log(`  ${code} ${heights.length} 次，页高最大 ${Math.max(...heights)}`)
if (sum.错) process.exitCode = 1
