// The inline axis grows to the right (horizontal) or down (vertical).
// Only independent, full-width marks can donate empty space.
const opening = /^[（〔［｛〈《「『【〖〘〚“‘]$/u
const closing = /^[）〕］｝〉》」』】〗〙〛”’，。、．：；！？]$/u
const cjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]\p{Mark}*$/u

function punctuation(str,run,glyph,size,pen,axis,outline) {
  if (run.orientation || run.level%2 || glyph.advance*4 < size*3) return
  const before = opening.test(str)
  if (!before && !closing.test(str)) return
  const shape = outline(glyph)
  if (!shape) return
  const low = glyph.x-pen+shape.bounds[axis]
  const high = glyph.x-pen+shape.bounds[axis+2]
  const blank = before ? low : glyph.advance-high
  const cut = Math.max(0,Math.min(blank-Math.ceil(size/16),Math.floor(Math.min(glyph.advance,size)/2)))
  return {before,cut,size}
}

// At a shared boundary trim just one side. Positive trims the previous
// mark's tail, negative trims the following mark's head.
function boundary(a,b) {
  const tail = a && !a.before ? a.cut : 0
  const head = b?.before ? b.cut : 0
  const cap = Math.floor(Math.min(a?.size ?? Infinity,b?.size ?? Infinity)/2)
  return tail>=head ? Math.min(tail,cap) : -Math.min(head,cap)
}

// Index exact nominal side bearings once. Query the savings for a candidate
// in constant time, including both newly exposed line edges.
export function punctuationIndex(text,offset,vertical) {
  const marks = new Map()
  return {
    add(run,size,outline) {
      if (run.orientation || run.level%2) return
      let pen = 0
      for (const [i,g] of run.glyphs.entries()) {
        if (g.end===g.start+1 && run.glyphs[i-1]?.start!==g.start && run.glyphs[i+1]?.start!==g.start) {
          const at = g.start-offset
          const mark = punctuation(text[at],run,g,size,pen,+vertical,outline)
          if (mark) marks.set(at,mark)
        }
        pen += g.advance
      }
    },
    savings() {
      if (!marks.size) return
      const sums = new Float64Array(text.length+1)
      for (let i=1;i<text.length;i++) {
        const a = marks.get(i-1), b = marks.get(i)
        sums[i+1] = sums[i] + (a && b ? Math.abs(boundary(a,b)) : 0)
      }
      return (start,end)=>end<=start ? 0 : sums[end]-sums[start+1] +
        boundary(marks.get(end-1),null)-boundary(null,marks.get(start))
    },
  }
}

function clusters(line,text,offset,styles,vertical,compress) {
  const result = [], axis = +vertical
  for (const run of line.runs) {
    const size = styles[run.span].size
    const glyphs = run.glyphs
    let pen = 0
    for (let i=0;i<glyphs.length;) {
      const first = i, g = glyphs[i]
      const str = text.slice(g.start-offset,g.end-offset)
      let lo = Infinity, hi = -Infinity, advance = 0
      do {
        const glyph = glyphs[i++]
        advance += glyph.advance
        if (!glyph.ref) continue
        lo = Math.min(lo,run.x+glyph.x+glyph.ref.bounds[axis])
        hi = Math.max(hi,run.x+glyph.x+glyph.ref.bounds[axis+2])
      } while (i<glyphs.length && (run.orientation || glyphs[i].start===g.start))
      const mark = compress && i===first+1 && punctuation(str,run,g,size,pen,axis,v=>v.ref)
      result.push({run,first,end:i,size,lo,hi,mark,before:0,delta:0,limit:0,
        ideograph:!run.orientation && cjk.test(str), space:!run.orientation && str===' '})
      pen += advance
    }
  }
  return result
}

function trim(cells,natural) {
  // Overhangs can extend beyond the nearest mark. Protect the complete ink
  // to either side of each boundary, including bearings of other fonts.
  let low = natural
  for (let i=cells.length-1;i>=0;i--) {
    low = Math.min(low,cells[i].lo)
    cells[i].suffix = low
  }
  let high = 0, removed = 0
  for (let i=0;i<=cells.length;i++) {
    const a = cells[i-1], b = cells[i]
    if ((!a || a.mark) && (!b || b.mark)) {
      const request = boundary(a?.mark,b?.mark)
      const available = (b?.suffix ?? natural)-removed-high-1
      const amount = Math.max(0,Math.min(Math.abs(request),available))
      if (request<0) {
        b.before = amount
        b.delta -= amount
      } else if (amount) a.delta -= amount
      removed += amount
    }
    if (b) high = Math.max(high,b.hi-removed)
  }
  return removed
}

function stretch(cells,spare) {
  let capacity = 0
  const gaps = []
  for (let i=0;i<cells.length-1;i++) {
    const a = cells[i], b = cells[i+1]
    if (a.space && i && !cells[i-1].space && !b.space) a.limit = Math.floor(a.size/3)
    if (a.ideograph && b.ideograph) a.limit = Math.floor(Math.min(a.size,b.size)/4)
    if (a.limit>0) {
      capacity += a.limit
      gaps.push(a)
    }
  }
  // Equal shares with individual caps. Find the largest integer share that
  // fits, then give one extra micrometre to each remaining gap in visual order.
  const amount = Math.min(capacity,spare)
  let low = 0, high = amount
  while (low<high) {
    const mid = Math.ceil((low+high)/2)
    let used = 0
    for (const gap of gaps) used += Math.min(mid,gap.limit)
    if (used<=amount) low = mid
    else high = mid-1
  }
  let remainder = amount
  for (const gap of gaps) {
    const share = Math.min(low,gap.limit)
    gap.delta += share
    remainder -= share
  }
  for (const gap of gaps) {
    if (!remainder) break
    if (low<gap.limit) { gap.delta++; remainder-- }
  }
  return amount
}

function extent(line,cells,natural,commit) {
  let delta = 0, left = 0, right = 0, current, runShift
  for (const c of cells) {
    const shift = delta-c.before
    left = Math.min(left,c.lo+shift)
    right = Math.max(right,c.hi+shift)
    if (commit) {
      if (current!==c.run) {
        current = c.run
        runShift = delta
        current.x += runShift
      }
      for (let i=c.first;i<c.end;i++) current.glyphs[i].x += shift-runShift
      current.glyphs[c.end-1].advance += c.delta
      current.advance += c.delta
    }
    delta += c.delta
  }
  line.advance = natural+delta
  line.inset = -left
  line.used = Math.max(right,line.advance)-left
}

export function adjustSpacing(line,text,offset,styles,options,width,final) {
  const compress = options.punctuation==='compress'
  const justify = options.align==='justify' && !final
  const natural = line.advance
  const cells = clusters(line,text,offset,styles,line.direction==='ttb',compress)
  const compressed = compress ? trim(cells,natural) : 0
  if (compressed) extent(line,cells,natural,false)
  if (line.used>width) return
  const stretched = justify && width>line.used ? stretch(cells,width-line.used) : 0
  if (compressed || stretched) extent(line,cells,natural,true)
  line.spacing = {natural,compressed,stretched,justified:justify && line.used===width}
}
