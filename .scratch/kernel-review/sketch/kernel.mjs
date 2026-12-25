// 验证新内核能否成立的草图，不是产品代码。
// 塑形、断行、字形轮廓与 SVG 编码直接复用 src/，这里只重写它们之上的空间层。
//
// 六种节点 shape、text、layer、split、flow、use，以及组件里的叶子 region。for / when 属于子项位置，不是节点。
// 页、分栏段、带槽的组件是同一件事：use 引用一个带区域的组件，把内容灌进区域。整份文件就是最外层的一次 use。
// 区域可以起名，一个名字一条内容，各走各的。名叫 notes 的区域收注，一条注落在它后面的第一个注区。
// 区域的高度由容器给，内容就一片片接着排。高度跟着内容走，里面就是一整块：放不下便整块去下一处，不拆开。
// 只有一个节点协议。内容不带任何几何，几何全部由余地提供：
//   open(node, env) → { take(room) → piece | null, done(), mark() → 复位函数 }
//   room  = { w, h, id, fixed, sheet, page, keep, only, at(y, 行高) → [左, 宽], next() → room }
//     fixed 表示高度已定；sheet 表示这是一整张纸，没有别处可换；at 是避开障碍后每一行可用的一段；next 是下一块地方，没有它，或者它什么也不给，就是到头了
//     id 说这是哪一种地方。纸要多少有多少，种类却没有几种：id 相同，样子就相同，后面接着的也相同，同样的内容再问一遍，答案不会变
//     keep 是成组的规则守到哪一档：true 全守；没写就先全守，哪里都守不住才往下放；false 标题不必跟着下一项；0 段落也不必一处至少两行
//     only 表示里面的组件只用第一个还有内容可放的区域
//     还有 follow 和 carry，只在组件与区域之间传话：区域用 follow 问内容有多高，用 carry 托付每一片开头要重画的东西
//   piece = { height, guides:{ top, middle, baseline }, notes, draw(x, y, H, page) }
//     guides 是供旁边对齐的参考线，盒和区域如实转达里面内容的；notes 是这一片带着的注，一层层往外递，递到有注区的组件为止
// take 返回 null 只有一个意思：这里放不下，什么都没有动。有没有剩下的内容只由 done 回答，空的内容一开始就是 done。
// 不能分片的位置用 all 一次取完，取不完就抛 OVERFLOW，由外面最近的流或组件接住，当成放不下。
// 量高是向无限的余地取一次，分片是反复 take，试排是 mark 后再复位，成像是 draw。任何节点都能进入分页流。
import { place } from '../../../src/story.mjs'
import { fontBook, withFonts } from '../../../src/fonts.mjs'
import { paragraph } from '../../../src/shaping.mjs'
import { pathBounds } from '../../../src/path.mjs'

export class Fault extends Error {
  constructor(code, message, issues) { super(code + '：' + message); this.code = code; this.issues = issues }
}

// ── 切分 ────────────────────────────────────────────────────────────────
// 只对参考线取整，宽度由两条线相减得到。n 栏与 2n 栏的公共边因此总是同一个整数。
export function cut(length, tracks, gap = 0) {
  const weight = t => typeof t === 'number' ? 0 : t.fr
  const parts = tracks.reduce((n, t) => n + weight(t), 0)
  const free = length - gap * (tracks.length - 1) - tracks.reduce((n, t) => n + (weight(t) ? 0 : t), 0)
  if (free < 0) return null
  const share = seen => parts ? Math.floor(free * seen / parts) : 0
  let base = 0, seen = 0
  return tracks.map(t => {
    const start = base + share(seen)
    if (weight(t)) seen += t.fr; else base += t
    const end = base + share(seen)
    base += gap
    return [start, end]
  })
}

// ── 相位 ────────────────────────────────────────────────────────────────
// 每个值有「何时可知」，每个属性有「最迟何时要用」。可知不晚于要用，绑定才成立。
const PHASE = ['写稿时', '数据到达时', '落到某一页时', '全部页排完后']
const PLACE = { page: 2, 'page.total': 3 }                 // 余地带来的事实，和宽高一样，哪里都看得见
const PIECE = { piece: 2 }                                 // 每一片重画一次的东西（carry、有内容要灌的组件）知道自己是第几片
const refs = v => typeof v !== 'string' ? [] : v[0] === '=' ? [v.slice(1).replace('!', '')]
  : [...v.matchAll(/\{([^}|]+)/g)].map(m => m[1])

export function check(design) {
  const issues = []
  // due 是几何的截止相位。高度由外部给定的盒先留位、后填字，内容可以等到最后。
  // names 是这里看得见的名字和它们何时可知。组件看不见调用处的名字，只看得见实参；实参何时可知由调用处写的值决定，所以检查能穿过组件。
  function walk(node, path, due, sized, names) {
    const born = ref => names[ref] ?? names[ref.split('.')[0]], phase = v => Math.max(0, ...refs(v).map(ref => born(ref) ?? 0))
    const need = (value, due, at, why) => refs(value).forEach(ref => {
      if (born(ref) === undefined) issues.push(`${path}${at}：这里看不见 ${ref}`)
      else if (born(ref) > due) issues.push(`${path}${at}：${ref} 要到「${PHASE[born(ref)]}」才可知，而「${PHASE[due]}」就要用它来定${why}。`)
    })
    need(node.for, due, '/for', '出现几份')
    if (node.for) names = { ...names, row: phase(node.for) }
    need(node.when, due, '/when', '这一项在不在')
    need(node.at, due, '/at', '注挂在哪一行')
    sized ||= node.h !== undefined
    if (node.axis === 'x' && node.align && sized) issues.push(`${path}/align：高度已经给定，每一格都撑满，没有可以对齐的余地`)
    if (node.kind === 'text') need(node.text, sized ? 3 : due, '/text', '这段文字的高度')
    if (node.notes && path.includes('/notes/')) issues.push(`${path}：注里不能再带注`)
    node.notes?.forEach((note, i) => walk(note, `${path}/notes/${i}`, due, false, names))
    if (node.kind === 'shape') for (const [at, v] of Object.entries({ w: node.w?.ratio, h: node.h?.ratio, fill: node.fill })) need(v, 3, '/' + at)
    if (node.carry) walk(node.carry, path + '/carry', 2, false, { ...names, ...PIECE })
    if (node.kind === 'use') {
      const named = design.components?.[node.component], filled = !!node.children, turn = filled || names.piece ? PIECE : {}, args = { ...PLACE, ...turn }
      for (const [k, v] of Object.entries(node.args ?? {})) { need(v, 3, '/args/' + k); args['args.' + k] = phase(v) }
      // 内容只有一份，不能读页码。带区域的组件每一片重画一次，所以可以。
      walk(named ?? node.component, named ? '/components/' + node.component : path + '/component', filled ? 2 : due, sized, named ? args : { ...names, ...turn })
    }
    // 一项的高度由谁给定：流里占满余地的一项、上下切分里写了尺寸的格子，由外面给；其余跟着自己所在的盒。
    const given = child => node.kind === 'flow' || node.kind === 'use' ? !!child.size?.fr : node.axis === 'y' && child.size !== undefined && !child.size.fr ? child.size !== 'auto' : sized
    const list = Array.isArray(node.children) ? { '': node.children } : node.children ?? {}
    for (const [name, children] of Object.entries(list)) children.forEach((child, i) => walk(child, `${path}/children/${name && name + '/'}${i}`, due, given(child), names))
  }
  walk(design.body, '/body', 1, true, { data: 1, ...PLACE })
  return issues
}

// ── 内核 ────────────────────────────────────────────────────────────────
const format = { money: v => (v / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',') }
// 实参回到写下它的那一处求值，只有「现在是第几页」跟着落点走。
const get = (ref, env) => {
  if (ref[0] === '!') return !get(ref.slice(1), env)
  const [head, ...rest] = ref.split('.')
  if (head === 'args') env = { args: value(env.args[rest.shift()], { ...env.outer, page: env.page }) }
  const found = rest.reduce((o, k) => o?.[k], env[head])
  if (found == null) throw new Fault('UNKNOWN_VALUE', `${ref} 还不可知，或者根本没有`)
  return found
}
const value = (v, env) => typeof v !== 'string' ? v : v[0] === '=' ? get(v.slice(1), env)
  : v.replace(/\{([^}|]+)(?:\|(\w+))?\}/g, (_, ref, f) => f ? format[f](get(ref, env)) : get(ref, env))
const lean = (side, spare) => side === 'end' || side === 'bottom' ? spare : side === 'middle' ? Math.floor(spare / 2) : 0

// 对下一块地方做同样的改动。到头了，就还是没有。
const onward = (room, change) => room.next && (() => { const next = room.next(); return next && change(next) })
// 从余地里切出一块：上右下左各缩进一些，障碍跟着平移，下一块地方同样缩进。
const inset = (room, t, r, b, l) => ({ ...room, w: room.w - l - r, h: room.h - t - b,
  at: room.at && ((y, dy) => {
    const [left, width] = room.at(y + t, dy), from = Math.max(left, l), to = Math.min(left + width, room.w - r)
    return [from - l, Math.max(0, to - from)]
  }),
  next: onward(room, next => inset(next, t, r, b, l)) })
// 已经用掉上面 y 高，剩下的部分。下一块地方仍是完整的。
const below = (room, y) => ({ ...inset(room, y, 0, 0, 0), id: y ? room.id + '+' + y : room.id, fixed: false, sheet: room.sheet && !y, next: room.next })

// 一行高的带子里，避开所有障碍后最宽的一段。
const around = (w, boxes) => (y, dy) => {
  let a = 0, best = [0, 0]
  for (const [l, t, bw, bh] of [...boxes, [w, y, 0, dy]].sort((p, q) => p[0] - q[0])) {
    if (t >= y + dy || t + bh <= y) continue
    if (Math.min(l, w) - a > best[1]) best = [a, Math.min(l, w) - a]
    a = Math.max(a, l + bw)
  }
  return best
}

// 参考线的缺省值是顶边、中线、底边。里面是空的，或者字要到最后才填，就没有基线可报。
const datum = (h, more) => ({ top: 0, middle: h / 2, baseline: h, ...more })
const nothing = { height: 0, guides: datum(0, { baseline: null }), draw() {} }
// 几片摞起来或者排成一排，报的是其中第一条基线；一条也没有，就用整盒的底边。parts 是 [往下偏多少, 片]。
const firstLine = parts => { const lead = parts.find(([, p]) => p.guides.baseline !== null); return lead && { baseline: lead[0] + lead[1].guides.baseline } }

// 不可拆的内容：要么整块取走，要么留到下一个区域。
const whole = make => {
  let used = false
  return { done: () => used, mark: () => { const was = used; return () => { used = was } }, take(room) {
    const piece = used ? null : make(room)
    return piece && piece.height <= room.h ? (used = true, piece) : null
  } }
}

export function compose(design, data, files) {
  const issues = check(design)
  if (issues.length) throw new Fault('PHASE', issues[0], issues)
  const book = fontBook(Object.entries(files).map(([id, bytes]) => [id, { kind: 'font', bytes }]))
  return withFonts(book, () => layout(design, data, files, book))
}

function layout(design, data, files, book) {
  const outlines = {}, shapes = new Map(), stats = { tries: 0, lines: 0 }
  const budget = {
    shape() {}, line() {},
    addOutline(key, make) {
      if (!shapes.has(key)) {
        const commands = make()
        shapes.set(key, commands.length ? { serial: shapes.size, commands, bounds: pathBounds({ commands }) } : null)
      }
      return shapes.get(key)
    },
    publishOutline(s) { outlines[s.id ??= 'g' + Object.keys(outlines).length] = s.commands; return s.id },
  }
  const middle = Object.fromEntries(Object.entries(files).map(([id, bytes]) => [id, opticalMiddle(bytes)]))
  const color = c => design.colors[c] ?? c
  const len = v => design.sizes[v] ?? v
  const { step, base } = design.grid, [W, H] = design.size, rows = v => Math.ceil(v / step) * step

  // 子项列表是唯一的绑定位置：for 展开 0..n 份，when 是守卫。path 记下每一份出现在哪里，重排多少遍都不变。
  const expand = (children, env) => children.flatMap((node, slot) =>
    (node.for ? value(node.for, env).map(row => ({ ...env, row })) : [env]).map((e, i) => ({ ...e, path: `${env.path}/${slot}.${i}` }))
      .filter(e => !node.when || value(node.when, e)).map(e => ({ node, env: e, slot })))

  // 段落只塑形一次。一行由「起点、宽度」唯一决定，断过的行记下来，量高、分片、试排和落笔共用同一份。
  const shaped = new Map()
  function setText(node, env) {
    const text = String(value(node.text, env)), key = JSON.stringify([node.style, node.fill, node.align, !!env.grid, text])
    if (!shaped.has(key)) shaped.set(key, shapeText(node, env, text))
    return shaped.get(key)
  }
  function shapeText(node, env, text) {
    const s = design.styles[node.style], { leading } = s, indent = (s.indent ?? 0) * s.size
    const styles = [{ text, end: text.length, faces: s.fonts.map(id => book.get(id)), size: s.size,
      language: s.language, fill: color(node.fill ?? s.fill), index: 0, path: node.style }]
    // 光学中线来自字体文件：含汉字取字身中心，否则取大写字高的一半。
    const han = /\p{Script=Han}/u.test(text), face = s.fonts.find(id => middle[id].han === han) ?? s.fonts[0]
    const rise = Math.round(middle[face].rise * s.size)
    const baseline = env.grid ? leading - step + base : Math.round(leading / 2 + rise)
    const metrics = { lineHeight: leading, baseline, align: node.align ?? s.align ?? 'start', writingMode: 'horizontal-tb' }
    const p = paragraph(text, 0, styles, { ...metrics, direction: 'ltr', punctuation: 'compress' }, budget, node.style)
    const start = p.checkpoint(), rows = new Map()
    function fit(from, width) {
      const key = from[0] + ':' + width
      if (!rows.has(key)) {
        p.restore(from)
        const left = from === start ? indent : 0, line = p.fit(width - left)
        rows.set(key, line && { line, left, width: width - left, from, next: p.done() ? null : p.checkpoint() })
        stats.lines++
      }
      return rows.get(key)
    }
    const band = (room, y) => room.at?.(y, leading) ?? [0, room.w]
    // 从 from 起逐行向余地要宽度，直到排完或排满。太窄的行带跳过，字落到障碍下面。
    function lay(from, room) {
      const lines = []
      for (let y = 0; from && y + leading <= room.h; y += leading) {
        const [left, width] = band(room, y), row = fit(from, width)
        if (row) { lines.push({ ...row, y, left: left + row.left }); from = row.next }
        else if (width >= room.w) throw new Fault('LINE_TOO_NARROW', text.slice(0, 12))
      }
      return { lines, from }
    }
    // 这一块地方该留几行。段落在每一块地方至少留两行，后面怎样排会影响这里，所以要一直看到段落结束。
    // 先求能放两行的地方都不空着，排不成再允许空过。0 表示空过这一块。很长的段落看到 64 块以后，就当后面也排得下。
    function keep(start, room) {
      const rooms = [room], seen = new Set()
      const roomy = (from, room) => { let n = 0; for (let y = 0; n < 2 && y + leading <= room.h; y += leading) if (fit(from, band(room, y)[1])) n++; return n > 1 }
      const search = (from, i, skip) => {
        if (!(rooms[i] ??= rooms[i - 1].next?.())) return
        const key = [from[0], rooms[i].id, skip].join()
        if (seen.has(key)) return                                                       // 同样的剩余、同样的地方，刚才没排成
        seen.add(key)
        const { lines, from: rest } = lay(from, rooms[i])
        if (lines.length > 1 ? !rest || from !== start && i > 64 : !rest && !from[0]) return lines.length
        for (let n = lines.length; n > 1; n--) if (search(lines[n]?.from ?? rest, i + 1, skip) !== undefined) return n
        if ((skip || !roomy(from, rooms[i])) && search(from, i + 1, skip) !== undefined) return 0
      }
      return search(start, 0, false) ?? search(start, 0, true) ?? 0
    }
    const draw = (lines, x, y, page) => lines.forEach(({ line, left, width, y: top }) => {
      const runs = line.runs.map(r => ({ ...r, glyphs: r.glyphs.map(g => ({ ...g })) }))   // place 会改写行，所以画副本
      place({ ...line, runs }, { index: 0, left, top, width }, metrics, styles, page, x, y)
    })
    return { text, start, lay, keep, draw, leading, baseline, rise }
  }

  const kinds = {
    // 区域的高度由所在的容器给定，或者跟着内容走。不管哪一种，第一行的基线都照内容的报。carry 画在内容前面，没有内容就没有它。
    region: (node, env) => whole(room => {
      const r = { name: node.name ?? 'main', path: env.path, w: room.w, auto: !room.fixed, avoid: node.avoid, carry: node.carry && { node: node.carry, env } }
      if (r.auto ? !room.follow : r.name === 'notes') throw new Fault('REGION_HEIGHT', `区域 ${r.name} 的高度不能这样定`)
      const got = room.follow?.(r), h = r.auto ? got.height : room.h
      return { height: h, guides: datum(h, r.auto ? got.guides : got && { baseline: got.guides.baseline }), draw: (x, y, tall, page) => page.region({ ...r, x, y, h }) }
    }),

    shape: (node, env) => whole(room => {
      const h = room.fixed ? room.h : typeof node.h === 'object' ? 0 : node.h ?? 0
      return { height: h, guides: datum(h), draw: (x, y, tall, page) => page.late(() => {
        const last = { ...env, page: page.info }
        const size = (v, all) => v === undefined ? all : v.ratio !== undefined ? Math.round(all * value(v.ratio, last)) : len(v)
        const width = size(node.w, room.w), height = size(node.h, tall), [ax, ay] = node.anchor ?? []
        const left = x + lean(ax, room.w - width), top = y + lean(ay, tall - height), fill = color(value(node.fill, last))
        if (height > 0) page.emit(node.form === 'circle'
          ? { op: 'circle', cx: left + width / 2, cy: top + height / 2, r: width / 2, fill }
          : { op: 'rect', x: left, y: top, width, height, fill })
      }) }
    }),

    text(node, env) {
      let next                                          // undefined：还没开始；null：已排完；其余是下一行的起点
      const notes = here => expand(node.notes ?? [], { ...env, grid: false }).filter(note => here(value(note.node.at, note.env)))      // 注也是子项，at 是正文里的注号
      return { done: () => next === null, mark: () => { const was = next; return () => { next = was } }, take(room) {
        if (next === null) return null
        // 高度已定：先留位，等全部值可知再塑形，竖向按字体的光学中线居中。
        if (room.fixed) {
          next = null
          return { height: room.h, guides: datum(room.h, { baseline: null }), notes: notes(() => true), draw: (x, y, tall, page) => page.late(() => {
            const t = setText(node, { ...env, page: page.info }), { lines } = t.lay(t.start, { w: room.w, h: Infinity }), last = lines.at(-1).y
            if (last + t.leading > tall) throw new Fault('TEXT_OVERFLOW', String(value(node.text, { ...env, page: page.info })))
            t.draw(lines, x, y + Math.round(tall / 2 - last / 2 + t.rise) - t.baseline, page)
          }) }
        }
        const t = setText(node, env)
        const { lines, from } = t.lay(next ?? t.start, room), n = t.keep(next ?? t.start, room) || (room.keep === 0 ? lines.length : 0)
        if (!n) return null
        next = lines[n]?.from ?? from
        lines.length = n
        const top = lines[0].y, last = lines.at(-1).y
        const here = mark => { const at = t.text.indexOf(mark); if (at < 0) throw new Fault('NOTE_MARK', `正文里没有注号 ${mark}`); return at >= lines[0].line.start && at < lines.at(-1).line.consumedTo }
        return { height: last + t.leading, notes: notes(here),
          guides: { top: 0, baseline: top + t.baseline, middle: (top + last) / 2 + t.baseline - t.rise },
          draw(x, y, tall, page) {
            if (env.grid) page.baselines.push(...lines.map(l => [x, y + l.y + t.baseline]))
            page.late(() => t.draw(lines, x, y, page))
          } }
      } }
    },

    layer(node, env) {
      // 铺底的形状占整盒，每一片都重画。内容占内盒，逐片取走。
      const [t, r, b, l] = (node.pad ?? [0, 0, 0, 0]).map(len), kids = expand(node.children, env)
      const under = kids.map(k => k.node.kind === 'shape'), content = kids.map((k, i) => under[i] ? null : open(k.node, k.env))
      const inner = content.filter(Boolean)
      let started = false
      const mark = () => { const was = started, back = inner.map(c => c.mark()); return () => { started = was; back.forEach(f => f()) } }
      return { done: () => started && inner.every(c => c.done()), mark, take(room) {
        const tall = node.h ?? (room.fixed ? room.h : undefined), fixed = tall !== undefined, back = mark()
        if (tall > room.h) return null
        const outer = { ...room, h: tall ?? room.h, fixed, only: !fixed && room.only, next: fixed ? undefined : room.next }
        const pieces = kids.map((k, i) => under[i] ? open(k.node, k.env).take(outer) : content[i].done() ? nothing : content[i].take(inset(outer, t, r, b, l)))
        if (pieces.includes(null)) return back(), null                                 // 叠着的几份一起走，有一份放不下就都不取
        if (fixed && !inner.every(c => c.done())) throw new Fault('OVERFLOW', `内容放不进高 ${tall} µm 的盒`)
        started = true
        const height = tall ?? Math.max(...pieces.map((p, i) => p.height + (under[i] ? 0 : t + b))), lead = pieces.find((p, i) => !under[i] && p.guides.baseline !== null)?.guides
        return { height, guides: datum(height, lead && { middle: fixed ? tall / 2 : t + lead.middle, baseline: t + lead.baseline }), notes: carried(pieces),
          draw: (x, y, h, page) => pieces.forEach((p, i) => under[i] ? p.draw(x, y, h, page) : p.draw(x + l, y + t, h - t - b, page)) }
      } }
    },

    split: (node, env) => whole(room => {
      const kids = expand(node.children, env)
      if (node.axis === 'y') {
        // 高度已定，按比例分的格子分掉余下的；没定，它们也跟着内容走，一格格摞起来。跟着内容走的一格后面，仍从网格线开始。
        const sizes = kids.map(k => len(k.node.size) ?? { fr: 1 }), auto = kids.map((k, i) => sizes[i] === 'auto' || sizes[i].fr && !room.fixed ? all(k, { ...room, h: Infinity, fixed: false }) : null)
        const gap = len(node.gap) ?? 0, tall = (p, i) => env.grid && i < kids.length - 1 ? rows(p.height + gap) - gap : p.height
        const edges = cut(room.fixed ? room.h : Infinity, sizes.map((size, i) => auto[i] ? tall(auto[i], i) : size), gap), height = room.fixed ? room.h : edges.at(-1)?.[1] ?? 0
        const pieces = edges && kids.map((k, i) => auto[i] ?? all(k, { ...room, h: edges[i][1] - edges[i][0], fixed: true }))
        return edges && { height, guides: datum(height, firstLine(pieces.map((p, i) => [edges[i][0], p]))), notes: carried(pieces),
          draw: (x, y, h, page) => pieces.forEach((p, i) => p.draw(x, y + edges[i][0], p.height, page)) }
      }
      // 轨归容器所有时，缺席的子项仍占轨；轨由子项自带时，缺席即消失。
      const shared = design.tracks[node.tracks], first = []
      node.children.reduce((at, c, i) => (first[i] = at, at + (c.span ?? 1)), 0)
      const edges = shared ? cut(room.w, shared.tracks, shared.gap) : cut(room.w, kids.map(k => len(k.node.size) ?? { fr: 1 }), len(node.gap))
      if (!edges) throw new Fault('NO_SPACE', `宽 ${room.w} µm 放不下这些列`)
      const cells = kids.map((k, i) => {
        const from = shared ? first[k.slot] : i, to = shared ? from + (k.node.span ?? 1) - 1 : i, [left] = edges[from]
        return { left, node: k.node, piece: all(k, { ...room, w: edges[to][1] - left, h: room.fixed ? room.h : Infinity, at: undefined }) }
      })
      // 在网格上对齐只能整行往下推。有区域的一格里还有别的行，由它说了算；没有区域就看字；其余的迁就它们。
      const guide = c => c.piece.guides[node.align ?? 'top'], most = Math.max(0, ...cells.map(guide))
      const ruler = env.grid && (cells.find(c => holds(c.node)) ?? cells.find(c => c.node.kind === 'text')), line = ruler ? guide(ruler) + rows(most - guide(ruler)) : most
      const drop = c => room.fixed ? 0 : line - guide(c)
      const height = room.fixed ? room.h : Math.max(0, ...cells.map(c => drop(c) + c.piece.height))
      return { height, guides: datum(height, { ...firstLine(cells.map(c => [drop(c), c.piece])), [node.align ?? 'top']: line }), notes: carried(cells.map(c => c.piece)),
        draw: (x, y, h, page) => cells.forEach(c => c.piece.draw(x + c.left, y + drop(c), room.fixed ? h : c.piece.height, page)) }
    }),

    flow(node, env) {
      const items = node.items ?? expand(node.children, env), snap = v => env.grid ? rows(v) : v
      let i = 0, index = 0, current
      const mark = () => {
        const was = [i, index, current], back = current?.mark()
        return () => { [i, index, current] = was; back?.() }
      }
      // 空的一项不占地方。跳过它们以后还有没有东西，就是这条流排没排完。
      const done = () => {
        for (; i < items.length; i++, current = undefined) if (!(current ??= open(items[i].node, items[i].env)).done()) return false
        return true
      }
      // 每一片最前面都要重画的东西：流自己带的（表头），或者所在区域带的（注区的短线）。
      const lead = (room, n) => {
        const carry = node.carry ? { node: node.carry, env: { ...env, path: env.path + '/carry' } } : room.carry
        return carry && all({ node: carry.node, env: { ...carry.env, page: room.page, piece: { index: n + 1, first: !n } } }, { ...room, h: Infinity, fixed: false })
      }
      // 往后看的时候，后面每一处也都要先放它。
      const led = (room, n) => { const head = lead(room, n); return { ...head ? below(room, snap(head.height)) : room, next: onward(room, next => led(next, n + 1)) } }
      return { done, mark, take(from) {
        const out = [], n = index, head = lead(from, n), room = { ...from, carry: undefined, next: onward(from, next => led(next, n + 1)) }
        let y = 0, end = 0
        const put = (at, piece) => { out.push([at, piece]); y = snap(end = at + piece.height) }
        if (head) put(0, head)
        const heads = out.length
        // 从 y 处放一项。间距在片首自动消失，加上间距仍从网格线开始；要占满余地的一项，没有余地就去下一个区域。
        const set = (it, j, y, gap, keep) => {
          const child = items[j].node, at = snap(y + (gap ? len(child.space ?? node.gap ?? 0) : 0)), fixed = !!child.size?.fr && room.h < Infinity
          if (fixed && at >= room.h) return null
          const here = { ...below(room, at), fixed, keep }, back = it.mark(), take = room => fits(() => it.take(room), e => { if (here.sheet) throw e; back() })
          let piece = take(here)
          // 下一项跟不上，就把余地一行行收紧：分几栏的先变矮，再不行就拆开，剩下的去下一处和下一项在一起；不能拆的整块挪走。
          while (piece && child.keep && !fixed && (keep ?? true) && it.done() && !follows(j + 1, snap(at + piece.height))) {
            back()
            piece = take({ ...here, h: rows(piece.height) - step, id: here.id + '-' + piece.height })
          }
          return piece && [at, piece]
        }
        // 从 y 处接着放，下一项放不放得下。空的不算；后面什么也没有，就没有要跟的。
        const follows = (j, y) => {
          for (; j < items.length; j++) {
            const it = open(items[j].node, items[j].env)
            if (!it.done()) return !!set(it, j, y, true, room.keep || undefined)
          }
          return true
        }
        let { keep } = room
        while (!done()) {
          const got = set(current, i, y, out.length > heads, keep)
          if (!got) break
          put(...got)
          if (!current.done()) break
          if (!items[i].node.keep) keep ||= undefined                                    // 不要求跟随的，只是从最上面连着的这一串
        }
        if (out.length === heads) return null
        index++
        return { height: end, guides: out.length > 1 ? datum(end, firstLine(out)) : out[0][1].guides, notes: carried(out.map(([, p]) => p)),
          draw: (x, top, tall, page) => out.forEach(([at, p]) => p.draw(x, top + at, p.height, page)) }
      } }
    },

    // 组件加内容。高度已定（一张纸、一个格子）时组件铺满；没定时取装得下全部内容的最小高度，分几栏就自动均衡几栏。
    // 起了名字的组件看不见调用处，只看得见实参；就地写的组件看得见原地的名字。内容永远看得见写下它的地方。
    use(node, env) {
      const named = design.components?.[node.component], body = named ?? node.component
      const inner = named ? { grid: env.grid, page: env.page, piece: env.piece, path: env.path, args: node.args, outer: env } : env
      if (!node.children) return open(body, inner)               // 没有内容要灌。它若带着区域，就成了外层组件的区域
      const content = Object.fromEntries(Object.entries(Array.isArray(node.children) ? { main: node.children } : node.children)
        .map(([name, children]) => [name, open({ kind: 'flow', gap: node.gap, children }, { ...env, grid: true, path: `${env.path}/${name}` })]))
      const threads = Object.values(content), done = () => threads.every(c => c.done())
      let index = 0, idle = []                                   // idle：上次放下内容以来，白画过哪几种地方
      const mark = () => { const was = [index, idle], back = threads.map(c => c.mark()); return () => { [index, idle] = was; back.forEach(f => f()) } }
      const lay = (room, n, h, fixed, follow) => all({ node: body, env: { ...inner, page: room.page, piece: { index: n + 1, first: !n } } }, { w: room.w, h, fixed, page: room.page, follow })
      // 组件铺好以后，它的区域就是一块块余地，各自最多用 h 高。同名的前后相接，用完再接下一块地方里的同一个组件。
      const regions = frame => { const found = []; frame.draw(0, 0, frame.height, { region: r => found.push(r), regions: [], baselines: [], late() {} }); return found }
      const ground = (r, room) => ({ ...r, at: r.avoid && around(r.w, r.avoid), page: room.page, follow: room.follow })
      const enter = (room, n, found, h) => {
        const tall = r => r.auto ? r.h : Math.min(r.h, h), id = [room.id, !n, ...found.map(r => [r.name, r.w, tall(r)])].join()
        const rooms = found.map((r, i) => {
          const later = found.findIndex((q, j) => j > i && q.name === r.name)
          return { ...ground(r, room), id: id + '#' + i, h: tall(r), next: later > 0 ? () => rooms[later] : onward(room, next => ahead(next, n + 1, r.name)) }
        })
        return rooms
      }
      // 往后看的时候，注区和跟着内容走的区域都是空的，同一种地方铺出来的都一样，所以铺过的记下来。
      const frames = new Map(), ahead = (room, n, name, seen = new Set()) => {
        const h = Math.min(room.h, H), key = room.id + !n
        if (seen.has(key)) throw new Fault('NO_REGION', `后面一直没有区域 ${name}，内容没有地方去`)
        if (!frames.has(key)) frames.set(key, regions(fits(() => lay(room, n, h, true, () => nothing)) ?? nothing))
        return enter(room, n, frames.get(key), h).find(r => r.name === name) ?? onward(room, next => ahead(next, n + 1, name, seen.add(key)))?.()
      }
      return { done, mark, take(room) {
        const limit = Math.min(room.h, H), back = mark(), empty = done(), sizes = {}
        const left = name => content[name] && !content[name].done()
        // 高度跟着内容走的是一整块，没有下一块可接。一次取不完的，当作无限高，哪里都放不下。
        const block = r => left(r.name) ? fits(() => all(r, { ...ground(r, room), h: Infinity }, content[r.name])) ?? { ...nothing, height: Infinity } : nothing
        const frame = (h, fixed, follow) => fits(() => lay(room, index, room.fixed ? limit : h, fixed, follow), e => { if (first) fault = e })
        // 先给组件一个高度 h，看内容怎样落，再让跟着内容走的部分收到内容的高度。放不下就换一个高度再试。
        // 正文多放一行，可能多带来一条注，注又占掉正文的地方。所以注区从零加高，每次最多让正文少一行，直到放得下。
        // most 是最多用前几个还有内容可放的区域，0 表示只用第一个，里面的组件也一样。crowded 表示注在这里挤过正文。
        let first = room.sheet, fault
        const fill = (h, keep = room.keep, cap = h, most = room.only ? 0 : Infinity, crowded) => {
          for (let feet = {}, tall; ; first = false) {
            back()
            stats.tries++
            const shell = frame(h, true, r => !r.auto ? null : r.name === 'notes' ? { height: feet[r.path] ?? 0 } : sizes[r.path] ??= block(r))
            back()                                                                       // 量过的放回去
            if (!shell) {
              // 有整块的放不下：有别处可去，整个组件换地方；是整张纸，就从最后一块起，让它去下一页。
              const last = room.sheet && h === limit && Object.keys(sizes).findLast(path => sizes[path] !== nothing)
              if (last) sizes[last] = nothing
              return last && fill(h, keep, cap, most)
            }
            const rooms = enter(room, index, regions(shell), cap), put = {}, needs = rooms.filter(r => r.name !== 'notes' && left(r.name))
            const main = needs.filter(r => sizes[r.path] !== nothing)                    // 已经让到下一页的整块不算
            let notes = [...shell.notes ?? []], deep = 0, now = keep
            for (const r of rooms) {
              if (r.name !== 'notes') {
                if (left(r.name) && main.slice(0, most || 1).includes(r)) put[r.path] = r.auto ? block(r) : settle(content[r.name], { ...r, keep: now, only: !most })
                if (put[r.path]) now ||= undefined                                       // 规则只为最前面的一处放宽
                notes.push(...put[r.path]?.notes ?? [])
                if (!r.auto) deep = Math.max(deep, put[r.path]?.height ?? 0)
              } else if (notes.length) {
                put[r.path] = all({ node: { kind: 'flow', items: notes }, env: {} }, { w: r.w, h: Infinity, carry: r.carry, page: r.page })
                notes = []
              }
            }
            tall ??= Math.max(0, ...main.map(r => r.auto ? 0 : r.h))
            const short = rooms.findIndex(r => r.name === 'notes' && put[r.path]?.height > r.h), foot = rooms[short]
            if (foot) { feet[foot.path] = Math.min(put[foot.path].height, foot.h + (rooms[short - 1]?.h % step || step)); crowded = true; continue }
            // 注把正文全挤走了。先让路：各个区域是一起变矮的，后面内容的注会把前面的整块挤走，所以从最后一个区域起逐个让出来。
            // 再放宽：只剩最上面的一处还是不行，那是往后看的时候看不见注，在等一个并不存在的好地方。下一张纸不比这一张宽裕，就把规则放低一档。
            if (crowded && keep !== true && main.length && !main.some(r => put[r.path])) {
              const n = Math.min(most, main.length) - 1
              if (n >= 0) return fill(h, keep, cap, n, true)
              if (room.sheet && keep !== 0 && !main.some(r => r.next?.()?.h > tall)) return fill(h, keep === undefined ? false : 0, cap, Infinity, true)
            }
            const snug = frame(Infinity, room.fixed, r => put[r.path] ?? nothing)
            if (room.fixed || snug.height <= h) return { shell: snug, needs, put, notes }
            return deep ? fill(h, keep, deep - snug.height + h, most) : undefined        // 对齐首行可能把区域推低，把差额让出来再试
          }
        }
        let got = fill(limit)
        if (!got && fault) throw fault
        if (!got) return back(), null
        // 一点内容也没放下：有别处可去就换地方；是整张纸，或者这一片本来就没有区域（封面），组件照画，内容往后放。
        const small = got.needs.length, spot = room.id + !index
        if (empty || got.needs.some(r => got.put[r.path])) idle = []
        else if (small && !room.sheet) return null
        else if (idle.includes(spot)) throw new Fault(small ? 'NO_PROGRESS' : 'NO_REGION', `${small ? '区域都太小' : '一直没有区域'}，换一张一样的纸也不会变`)
        else idle = [...idle, spot]
        // 没有高度上限的地方，「先排满前一栏」没有意义，一律取装得下的最小高度。
        if (done() && (room.h === Infinity || (node.balance ?? !room.fixed))) for (let h = step; ; h += step) {
          got = h < limit ? fill(h, true, h, Infinity) : fill(limit)
          if (got && done()) break
        }
        index++
        const { shell, put, notes } = got
        return { height: shell.height, guides: shell.guides, notes, draw: (x, y, tall, page) => shell.draw(x, y, shell.height, { ...page, region(r) {
          page.regions.push(r)                          // 组件画到区域时才画里面的内容，所以区域写在哪里就叠在哪里
          put[r.path]?.draw(r.x, r.y, put[r.path].height, { ...page, regions: r.inside = [] })
        } }) }
      } }
    },
  }
  const open = (node, env) => kinds[node.kind](node, env)
  const carried = pieces => pieces.flatMap(p => p?.notes ?? [])
  // 里面有没有还没灌内容的区域。
  const holds = node => node.kind === 'region' || (node.kind === 'use' ? !node.children && holds(design.components?.[node.component] ?? node.component) : !!node.children?.some(holds))
  // 往一个区域里放。守着规则一样也放不下，就一档一档往下放；可是后面有守得更严的地方，就空过这里。
  const settle = (it, room) => {
    const undo = it.mark(), got = it.take(room)
    if (got || room.keep !== undefined) return got
    let loose = it.take({ ...room, keep: false })
    const stricter = loose ? [true] : [true, false]
    if (!(loose ??= it.take({ ...room, keep: 0 }))) return null
    const after = it.mark()
    undo()
    for (const keep of stricter)
      for (let r = room.next?.(), seen = new Set(); r && !seen.has(r.id); seen.add(r.id), r = r.next?.()) if (it.take({ ...r, keep })) return undo(), null
    after()
    return loose
  }
  // 一次取完。用在不能分片的位置，没有别处可去，取不完就是放不下。
  const all = (part, room, it = open(part.node, part.env)) => {
    if (it.done()) return nothing
    const piece = it.take({ ...room, keep: undefined, only: undefined, next: undefined })
    if (!piece || !it.done()) throw new Fault('OVERFLOW', `${part.name ? '区域 ' + part.name + ' 的内容' : part.node.kind} 放不进${room.h < Infinity ? ` ${room.w} × ${room.h} µm` : '一张纸'}`)
    return piece
  }
  // 放不下不是错，去下一处就是。
  const fits = (make, failed) => { try { return make() } catch (e) { if (e.code !== 'OVERFLOW') throw e; failed?.(e) } }

  // ── 一张张递纸 ────────────────────────────────────────────────────────
  // 页不是特殊的东西，只是高度已定、可以一直要下去的余地。最外层的内容取完，文件就结束。
  const facts = [], pages = [], it = open(design.body, { data, path: '' })
  const paper = n => ({ w: W, h: H, id: n ? '后页' : '首页', fixed: true, sheet: true, page: facts[n] ??= { number: n + 1, first: !n }, next: () => paper(n + 1) })
  do {
    const room = paper(pages.length), piece = it.take(room), thunks = []
    if (!piece) throw new Fault('NO_PROGRESS', '空白的一页也放不下下一片内容')
    if (piece.notes?.length) throw new Fault('NO_REGION', `第 ${pages.length + 1} 页有注，却没有注区`)
    const page = { info: room.page, thunks, ops: [], regions: [], baselines: [], budget, late: f => thunks.push(f), emit(op) { this.ops.push(op) },
      region() { throw new Fault('NO_CONTENT', '有区域，却没有内容要放进去') } }
    piece.draw(0, 0, H, page)
    pages.push(page)
  } while (!it.done())

  // 最后一个相位：总页数已知，尺寸早已留好，只剩填字与着色。
  for (const page of pages) {
    page.info.total = pages.length
    page.thunks.forEach(f => f())
  }
  stats.shaped = shaped.size
  return { pages, stats, paint: { version: 'paint/0.2', assets: {}, outlines, pages: pages.map(p => ({ width: W, height: H, ops: p.ops })) } }
}

// OS/2 表：大写字高的一半；含「一」字的字体取表意字身中心。
export function opticalMiddle(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = {}
  for (let i = 0; i < v.getUint16(4); i++) {
    const o = 12 + i * 16
    at[String.fromCharCode(...bytes.subarray(o, o + 4))] = v.getUint32(o + 8)
  }
  const upm = v.getUint16(at.head + 18), os2 = at['OS/2'], han = !!(v.getUint32(os2 + 46) >>> 27 & 1)
  return { han, rise: han ? (v.getInt16(os2 + 68) + v.getInt16(os2 + 70)) / 2 / upm : v.getInt16(os2 + 88) / 2 / upm }
}
