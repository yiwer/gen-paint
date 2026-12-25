import { fail } from './error.mjs'
import { fields,integer,tuple } from './core.mjs'

export function checkFlow(layout,path) {
  fields(layout,path,['kind'],['firstFrames','evenFrames','orphans','widows','maxPages','pageMultiple'])
  for (const [name,max] of [['maxPages',512],['pageMultiple',32],['orphans',16],['widows',16]]) {
    if (Object.hasOwn(layout,name)) integer(layout[name],path+'/'+name,1,max)
  }
  for (const name of ['firstFrames','evenFrames']) {
    if (!Object.hasOwn(layout,name)) continue
    const boxes = layout[name], at = path+'/'+name
    if (!Array.isArray(boxes) || !boxes.length || boxes.length>64) fail('compile','TEXT_FRAMES',at)
    boxes.forEach((box,i)=>{
      tuple(box,at+'/'+i,4)
      integer(box[2],at+'/'+i+'/2')
      integer(box[3],at+'/'+i+'/3')
    })
  }
  return layout
}

// Cache visited bands so retries never regenerate the same frame geometry.
// No trial can refund shape cost or emit glyphs into a page.
function column(iterator, owner) {
  const cache = []
  let ended = false
  return { owner, row:0, get(i) {
    while (i>=cache.length && !ended) {
      const item = iterator.next()
      if (item.done) ended = true
      else cache.push(item.value)
    }
    return cache[i]
  }}
}

function take(p,frame) {
  const lines = []
  let i = frame.row
  while (!p.done()) {
    const slot = frame.get(i++)
    if (!slot) break
    const line = p.fit(slot.width)
    if (line) lines.push({slot,line,next:i,state:p.checkpoint()})
  }
  return lines
}

// To fill a gap, only the last four pieces before it may be cut shorter, and
// columns left empty up to four pieces later belong to the same gap. Without
// this limit, the work to avoid one gap would grow with the length of the
// paragraph. Count pieces, not columns: one too short for a piece has no choice.
const reach = 4

// Solve a whole paragraph before committing any of its text. A locally valid
// split can leave an impossible widow several columns later. Try longer pieces
// first and visit each state once. Leaving a usable column empty has to wait
// until every other choice within reach has failed. Use a stack because a story
// may span 512 pages.
function solve(p,first,get,layout,path,cursor,charge) {
  const {orphans=1,widows=1} = layout
  const seen = new Set(), usable = new Set()
  const stack = [], gaps = []
  let index = first, prior, cap = false, split = false
  // Fill one column. Return its state if that completes the paragraph.
  function visit(frame) {
    const before = p.checkpoint()
    // How many earlier columns hold a piece of this paragraph.
    const placed = prior ? prior.placed+(prior.keep>0) : 0
    const occupied = frame.owner.entry.lines.length>0 ||
      (!!prior && prior.frame.owner===frame.owner && (prior.occupied || prior.keep>0))
    const key = [index,before[2],+(placed>0),+occupied].join(':')
    if (seen.has(key)) return
    seen.add(key)
    const lines = take(p,frame), done = p.done()
    const state = {frame,index,prior,before,lines,occupied,placed,keep:lines.length}
    if (done && (!placed || lines.length>=widows)) return state
    if (lines.length) split = true
    state.min = placed ? Math.max(orphans,widows) : orphans
    state.keep++
    // Never skip all frames of an empty page. Empty bands and covered
    // columns can be crossed when another column is available.
    state.skip = occupied || !frame.last
    // An empty column is usable once a legal piece has fitted in it. When the
    // text ends too early for one, the bands below it count as well. Remember
    // the column: cutting an earlier piece short may bring up a word too wide
    // for it, and that must not make skipping it free.
    if (!frame.row && (done ? frame.get(widows-1) : lines.length>=state.min)) usable.add(frame)
    state.wait = usable.has(frame)
    stack.push(state)
  }
  for (;;) {
    charge()
    const frame = get(index)
    if (!frame) cap = true
    else {
      try {
        const pieces = []
        for (let at=visit(frame);at;at=at.prior) pieces.push(at)
        if (pieces.length) return pieces.reverse()
      } catch (error) {
        const {output,page,node,keys} = frame.owner.entry
        error.instance ??= {output,page,node,keys}
        throw error
      }
    }
    for (;;) {
      // Nothing within reach has filled the latest gap. Let its columns stay
      // empty after all, in the order they were found.
      const gap = gaps.at(-1)
      if (gap && !(stack.at(-1)?.placed>=gap.placed-reach)) {
        stack.push(gap.steps.shift())
        if (!gap.steps.length) gaps.pop()
      }
      const at = stack.at(-1)
      if (!at) {
        const error = cap ? 'FLOW_PAGE_LIMIT' : split ? 'FLOW_KEEP' : 'FLOW_STALLED'
        fail('layout',error,path+(cap ? '/layout' : '/body'),String(cursor))
      }
      if (--at.keep>=at.min) {
        p.restore(at.lines[at.keep-1].state)
      } else if (at.skip && !at.wait) {
        at.skip = false
        at.keep = 0
        p.restore(at.before)
      } else {
        stack.pop()
        if (at.skip) {
          at.wait = false
          if (!(at.placed<=gaps.at(-1)?.placed+reach)) gaps.push({placed:at.placed,steps:[]})
          gaps.at(-1).steps.push(at)
        }
        continue
      }
      index = at.index+1
      // The next columns keep this choice while `at` moves on to shorter ones.
      prior = {...at}
      break
    }
  }
}

export function paginate(layout, path, build) {
  const flow = {}, columns = []
  let count = 0, cursor = 0, current = 0, remaining = 100000
  function get(index) {
    if (index===columns.length && count<(layout.maxPages ?? 512)) {
      const page = build(count++,flow)
      for (const [i,slots] of page.columns.entries()) {
        const frame = column(slots,page)
        frame.last = i===page.columns.length-1
        columns.push(frame)
      }
    }
    return columns[index]
  }
  const charge = ()=>{ if (--remaining<0) fail('layout','FLOW_SEARCH_LIMIT',path+'/layout') }
  get(0)
  try {
    const length = flow.material.text.length
    if (!length) columns[0].owner.entry.slice = [0,0]
    for (const p of flow.paragraphs()) {
      const pieces = solve(p,current,get,layout,path,cursor,charge)
      for (let j=0;j<pieces.length;j++) {
        const {frame,lines,keep,index} = pieces[j]
        current = index
        if (!keep) continue
        const {entry,draw} = frame.owner
        entry.slice ??= [cursor,cursor]
        for (let i=0;i<keep;i++) {
          const {line,slot,next} = lines[i]
          if (j===pieces.length-1 && i===keep-1 && line.consumedTo<length) line.consumedTo++
          draw(line,slot)
          frame.row = next
          cursor = entry.slice[1] = line.consumedTo
        }
      }
    }
    return columns[current].owner.entry.page+1
  } catch (e) {
    const {output,page,node,keys} = columns[current].owner.entry
    e.instance ??= {output,page,node,keys}
    throw e
  }
}
