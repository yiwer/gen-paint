// 运行：node .scratch/kernel-review/sketch/notes.mjs [输出目录]
// 试方案里最没把握的一条：正文和脚注的高度互相影响时，节点协议撑不撑得住，会不会停。
import { mkdirSync, writeFileSync } from 'node:fs'
import { compose } from './kernel.mjs'
import { design as base, data, files } from './demo.mjs'
import { breathe, columns, full, heights, paper, random, reading, region, step, stray, within } from './parts.mjs'
import { encodeSVG } from '../../../src/paint.mjs'

if (process.argv[2]) mkdirSync(process.argv[2], { recursive: true })

// 正文的高度和注的高度互相影响：多排一行，可能多带来一条注，注又挤掉正文。
// 一条注落在它后面的第一个注区，所以注区写在两栏下面就是整页共用，写进每一栏就是各栏各有各的。
const foot = { kind: 'region', name: 'notes', size: 'auto', carry: { kind: 'layer', h: 3600, children: [{ kind: 'shape', w: 18000, h: 200, anchor: ['start', 'middle'], fill: 'quiet' }] } }
const shared = n => ({ kind: 'split', axis: 'y', children: [{ ...columns(n), ...full }, foot] })
const own = n => ({ ...columns(n), children: [{ kind: 'split', axis: 'y', for: Array(n).fill(0), children: [{ ...region, ...full }, foot] }] })
const styles = { ...base.styles, foot: { ...base.styles.note, leading: 4000 }, line: { ...base.styles.body, indent: 0, align: 'start' } }
const cited = style => ({ kind: 'text', style, for: '=data.noted', text: '=row.text', notes: [{ kind: 'text', style: 'foot', for: '=row.notes', at: '=row.mark', text: '{row.mark}{row.text}' }] })
const annotate = (body, noted, size = base.size) => compose({ ...base, styles, size, body }, { ...data, noted }, files)

const remarks = ['当天潮高零点四米，是全月最低的一次。', '按进门时间计，两小时以内再次进门算折返。', '人数由值班的人在门口手工记录，十五分钟合计一次；同一个人反复进出只算一次。遇到团体到访，按实际人数记，并在当天的记录里另外注明。',
  '见六月号。', '到货单与入库数量不一致时，以入库数量为准。差额在下一个月的清单里补记，不回头改写已经印出来的这一份。']
let serial = 0, stops = 0
const essay = [...data.tide, ...data.wind, ...data.end, ...data.tide, ...data.wind, ...data.tide].map(text => {
  const notes = []
  return { notes, text: text.replace(/。/g, () => {
    if (stops++ % 3 !== 1) return '。'
    const mark = `〔${++serial}〕`
    notes.push({ mark, text: remarks[serial % remarks.length] })
    return mark + '。'
  }) }
})

// 从字形认出注号，逐个注区核对：里面的注必须正好是它前面那几个区域里出现的注号。
const letter = new Map(['body', 'foot'].flatMap(style => [...'〔〕0123456789'].map(text => {
  const { paint } = annotate({ kind: 'text', style, text }, [])
  return [JSON.stringify(paint.outlines[paint.pages[0].ops[0].ref]), text]
})))
const cites = (r, p, q) => p.ops.filter(o => o.op === 'outline' && within([o.x + 2000, o.y], { ...q, w: q.w + 2000 }))
  .map(o => letter.get(JSON.stringify(r.paint.outlines[o.ref])) ?? ' ').join('').match(/〔\d+〕/g) ?? []
function astray(r) {
  const all = []
  let wrong = 0
  for (const p of r.pages) {
    let due = []
    for (const q of p.regions) {
      const found = cites(r, p, q)
      if (q.name !== 'notes') { due.push(...found); continue }
      if (found.join() !== due.join()) wrong++
      all.push(...found)
      due = []
    }
    wrong += due.length
  }
  return wrong + (all.join() !== essay.flatMap(row => row.notes.map(note => note.mark)).join())
}
for (const [name, inside] of [['整页共用一个注区', shared(2)], ['每栏各有注区', own(2)]]) for (const balance of [false, true]) {
  const body = { kind: 'use', balance, component: paper(inside), children: [cited('body')] }, whole = annotate(body, essay), text = reading(whole)
  if (process.argv[2] && !balance) encodeSVG(whole.paint).forEach((s, i) => writeFileSync(`${process.argv[2]}/notes.${inside.axis === 'y' ? 'shared' : 'own'}.${i + 1}.svg`, s))
  const all = heights.map(h => annotate(body, essay, [base.size[0], h])), wrong = all.filter(r => reading(r) !== text || stray(r) || astray(r))
  console.log(`${name}${balance ? '，末页均衡' : ''}：${serial} 条注，40 种页高排成 ${[...new Set(all.map(r => r.pages.length))].sort().join('、')} 页；注和注号不在一处、漏、重或正文离格 ${wrong.length} 次，最多试排 ${Math.max(...all.map(r => r.stats.tries))} 次`)
}

// 一个不能拆的盒带一条短注，后面的正文带一条长注。盒单独放得下，加上后面的正文也该放得下：该让路的是正文，不是盒。
const [box, after] = [[80, 0, 10], [60, 200, 200]].map(([head, tail, foot], i) => ({ text: `${'潮'.repeat(head)}〔${i + 1}〕${'潮'.repeat(tail)}`, notes: [{ mark: `〔${i + 1}〕`, text: '水'.repeat(foot) }] }))
const boxed = { kind: 'use', component: shared(2), children: [{ kind: 'split', axis: 'x', for: '=data.box', children: [{ ...cited('line'), for: undefined }] }, cited('line')] }
const onFirst = (h, noted) => { try { return compose({ ...base, styles, size: [120000, h], body: boxed }, { ...data, box: [box], noted }, files).pages[0].regions[0].inside } catch (e) { if (e.code !== 'NO_PROGRESS') throw e } }
const low = Array.from({ length: 40 }, (_, i) => 30000 + i * 1000).filter(h => onFirst(h, []))
console.log(`盒带短注、正文带长注：盒单独放得下的 ${low.length} 种页高里，盒被后面的注挤出第 1 页 ${low.filter(h => !onFirst(h, [after])).length} 次`)

// 每段只有一行的稿子可以逐行硬算：各栏一样高，从最多的行数往下试，第一个连同注一起放得下的就是答案。都放不下就少用一栏再试。
function byHand(feet, height, across) {
  const counts = []
  for (let at = 0; at < feet.length;) {
    let taken, rows
    for (let n = across; n && !taken; n--) for (rows = Math.floor(height / step); rows; rows--) {
      const some = feet.slice(at, at + n * rows), sum = some.reduce((a, b) => a + b, 0)
      if (rows * step + (sum && sum + foot.carry.h) <= height) { taken = some; break }
    }
    if (!taken) return
    for (let k = 0; k < across; k++) counts.push(taken.slice(k * rows, (k + 1) * rows).length)
    at += taken.length
  }
  return counts
}
const trimmed = counts => counts && JSON.stringify(counts.slice(0, counts.findLastIndex(n => n) + 1))
const pick = random(7), sum = { 不同: 0, 都放不下: 0, 行: 0, 注: 0 }
for (let k = 0; k < 300; k++) {
  const n = 1 + pick(3), one = !!pick(2), wide = 40000 * n + base.sizes.gutter * (n - 1), height = 40000 + pick(160000), fits = Math.floor((one ? wide : 40000) / 2500)
  let count = 0
  // 注号不到四个字宽，再加几整行的字，注的行数就定下来了。
  const lines = Array.from({ length: 5 + pick(60) }, () => {
    const notes = Array.from({ length: pick(4) ? 0 : 1 + pick(3) }, () => ({ mark: `〔${++count}〕`, rows: 1 + pick(4) }))
    return { text: '潮' + notes.map(note => note.mark).join(''), notes: notes.map(note => ({ ...note, text: '水'.repeat(fits * (note.rows - 1)) })) }
  })
  const answer = trimmed(byHand(lines.map(line => line.notes.reduce((a, note) => a + note.rows * styles.foot.leading, 0)), height, one ? n : 1))
  let got
  try {
    const r = annotate({ kind: 'use', component: (one ? shared : own)(n), children: [cited('line')] }, lines, [wide, height])
    got = trimmed(r.pages.flatMap(p => p.regions.filter(q => q.name === 'main').map(q => p.baselines.filter(at => within(at, q)).length)))
  } catch (e) { if (e.code !== 'NO_PROGRESS') throw e }
  if (!answer && !got) sum.都放不下++
  else if (answer !== got) sum.不同++
  sum.行 += lines.length
  sum.注 += count
  await breathe()
}
console.log(`每段一行的随机稿 300 组，共 ${sum.行} 行、${sum.注} 条注：各栏行数与逐行硬算不同 ${sum.不同} 组，两边都说放不下 ${sum.都放不下} 组`)

// 每段几行的稿子排成一栏，也能硬算。行数从多往少试，段落在每一页至少两行，剩下的在后面的空页里也要排得成。
// 哪里都排不成，或者连着注怎么也放不下，才许最上面的一段有多少放多少。
function byRule(paragraphs, height) {
  const most = Math.floor(height / step), counts = [], fine = n => !n || n > 1 && (most > 2 || most === 2 && n % 2 === 0)
  const share = (n, room, whole) => { for (let k = Math.min(n, room); k; k--) if (k > 1 ? fine(n - k) : k === n && whole) return k; return 0 }
  for (let i = 0, from = 0; i < paragraphs.length;) {
    let page
    for (const loose of [false, true]) for (let room = most; room && !page; room--) {
      let at = [i, from], used = 0, feet = 0, forced = false
      for (let j = i, start = from; j < paragraphs.length && used < room; j++, start = 0) {
        const rest = paragraphs[j].length - start
        let n = share(rest, room - used, !start)
        if (!n && !used && (loose || !share(rest, most, !start))) [n, forced] = [Math.min(rest, room), true]
        feet += paragraphs[j].slice(start, start + n).reduce((a, b) => a + b, 0)
        used += n
        at = n < rest ? [j, start + n] : [j + 1, 0]
        if (n < rest) break
      }
      if (!used) break
      if (room * step + (feet && feet + foot.carry.h) <= height) page = { used, at, forced }
    }
    if (!page) return
    counts.push(page.used)
    if (page.forced) eased++
    ;[i, from] = page.at
  }
  return counts
}
// 一行十二个字，写着这是第几段第几行，所以整行都能当注号。
let eased = 0
const signs = [...'水风日月人山海光上下大小一二三四'], code = n => signs[n >> 4] + signs[n & 15], tally = { 不同: 0, 都放不下: 0, 行: 0, 注: 0 }
for (let k = 0; k < 300; k++) {
  const height = 6000 + pick(70000), made = Array.from({ length: 3 + pick(20) }, (_, i) => Array.from({ length: 1 + pick(9) }, (_, j) => ({ mark: '潮' + code(i) + code(j) + '水'.repeat(7), rows: pick(4) ? 0 : 1 + pick(3) })))
  const answer = JSON.stringify(byRule(made.map(rows => rows.map(row => row.rows * styles.foot.leading)), height))
  let got
  try {
    const r = annotate({ kind: 'use', component: shared(1), children: [{ ...cited('line'), notes: [{ kind: 'text', style: 'foot', for: '=row.notes', at: '=row.mark', text: '=row.text' }] }] },
      made.map(rows => ({ text: rows.map(row => row.mark).join(''), notes: rows.filter(row => row.rows).map(row => ({ mark: row.mark, text: '水'.repeat(16 * row.rows) })) })), [40000, height])
    got = JSON.stringify(r.pages.map(p => p.baselines.length))
  } catch (e) { if (e.code !== 'NO_PROGRESS') throw e }
  if (!answer && !got) tally.都放不下++
  else if (answer !== got) tally.不同++
  tally.行 += made.flat().length
  tally.注 += made.flat().filter(row => row.rows).length
  await breathe()
}
console.log(`每段一到九行的随机稿 300 组，共 ${tally.行} 行、${tally.注} 条注：各页行数与按规则硬算不同 ${tally.不同} 组，两边都说放不下 ${tally.都放不下} 组；其中 ${eased} 页要放宽才放得下`)
try { annotate({ kind: 'use', component: paper(columns(2)), children: [cited('body')] }, essay) } catch (e) { console.log('  ✗ ' + e.message) }
