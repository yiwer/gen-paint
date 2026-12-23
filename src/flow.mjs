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

// Solve a whole paragraph before committing any of its text. A locally valid
// split can leave an impossible widow several columns later. Try longer prefixes
// first and memoize failed suffixes. Use a stack because a story may span 512 pages.
function solve(p,first,get,layout,path,cursor,charge) {
  const {orphans=1,widows=1} = layout
  const stack = [], failed = new Set()
  let index = first, cap = false, split = false
  for (;;) {
    charge()
    const frame = get(index)
    if (!frame) cap = true
    else {
      const before = p.checkpoint()
      const prior = stack.at(-1)
      const continuation = !!prior && (prior.continuation || prior.keep>0)
      const occupied = frame.owner.entry.lines.length>0 ||
        (!!prior && prior.frame.owner===frame.owner && (prior.occupied || prior.keep>0))
      const key = [index,before[2],+continuation,+occupied].join(':')
      if (!failed.has(key)) {
        let lines
        try { lines = take(p,frame) }
        catch (error) {
          const {output,page,node,keys} = frame.owner.entry
          error.instance ??= {output,page,node,keys}
          throw error
        }
        const state = {frame,index,before,key,lines,occupied,continuation}
        if (p.done() && (!continuation || lines.length>=widows)) {
          state.keep = lines.length
          stack.push(state)
          return stack
        }
        if (lines.length) split = true
        state.min = continuation ? Math.max(orphans,widows) : orphans
        state.keep = lines.length+1
        // Never skip all frames of an empty page. Empty bands and covered
        // columns can be crossed when another column is available.
        state.skip = occupied || !frame.last
        stack.push(state)
      }
    }
    for (;;) {
      const at = stack.at(-1)
      if (!at) {
        const error = cap ? 'FLOW_PAGE_LIMIT' : split ? 'FLOW_KEEP' : 'FLOW_STALLED'
        fail('layout',error,path+(cap ? '/layout' : '/body'),String(cursor))
      }
      if (--at.keep>=at.min) {
        p.restore(at.lines[at.keep-1].state)
      } else if (at.skip) {
        at.skip = false
        at.keep = 0
        p.restore(at.before)
      } else {
        failed.add(at.key)
        stack.pop()
        continue
      }
      index = at.index+1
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
