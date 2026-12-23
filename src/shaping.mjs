import { hb, makeBidi, graphemeSegments, Rules } from './vendor/type.mjs'
import { verticalFont } from './vertical.mjs'
import { punctuationIndex, adjustSpacing } from './spacing.mjs'
import { fail } from './error.mjs'

const bidi = makeBidi()
// Horizontal scale belongs to the shaped run only during outline construction.
const acrossScale = new WeakMap()
const joiningControl = /[\u200B-\u200D]/u
function equivalent(a,b) {
  return a===b || (!a.orientation && !b.orientation && a.size===b.size && a.fill===b.fill && a.language===b.language &&
    a.faces.length===b.faces.length && a.faces.every((f,i)=>f===b.faces[i]))
}
const rules = new Rules()
const script = cp => /\p{Script=Arabic}/u.test(cp) ? 'Arab' : /\p{Script=Han}/u.test(cp) ? 'Hani' :
  /\p{Script=Latin}/u.test(cp) ? 'Latn' : /[\p{Script=Common}\p{Script=Inherited}]/u.test(cp) ? '' : 'other'

export function fontBook(assets) {
  const book = new Map()
  for (const [id,asset] of assets) {
    if (asset.kind !== 'font') continue
    const face = new hb.Face(new hb.Blob(asset.bytes.buffer),0)
    const font = new hb.Font(face)
    if (!face.upem) fail('link','FONT_FORMAT','/resources/'+id)
    const vertical = verticalFont(face,font,id,asset.bytes)
    book.set(id,{id,font,upem:face.upem,vertical})
  }
  return book
}

// Preserve the original UTF-16 offsets, including combining marks. A span boundary
// inside a grapheme is invalid even when the two spans happen to have equal styles.
function items(text,offset,styles,levels,path,vertical) {
  const groups = []
  let si = 0
  for (const {segment,index} of graphemeSegments(text)) {
    const start = offset+index, end = start+segment.length
    while (styles[si].end <= start) si++
    const style = styles[si]
    if (end > style.end) fail('layout','SPLIT_GRAPHEME',path+'/spans/'+si)
    const turned = style.orientation
    if (vertical && !turned && !/^[\p{Script=Han}\u3000-\u303f\uff01-\uff60\u2014\u2026]+$/u.test(segment)) {
      fail('layout','VERTICAL_SCRIPT',style.path+'/text',String(start))
    }
    const prev = groups.at(-1)
    // A rotated or combined span is shaped in one face, including spaces.
    const face = turned && prev?.style===style ? prev.face : style.faces.find(({font,vertical:enabled}) => {
      if (vertical && !turned && !enabled) return false
      for (const c of turned ? style.text : segment) {
        if (!joiningControl.test(c) && !font.nominalGlyph(c.codePointAt(0))) return false
      }
      return true
    })
    if (!face && turned) fail('layout','ORIENTATION_FONT',style.path+'/fonts')
    if (!face) fail('layout','GLYPH_UNAVAILABLE',style.path+'/text',String(start))
    const level = vertical ? 0 : levels[index], sc = turned ? 'Latn' : vertical ? 'Hani' : script(String.fromCodePoint(segment.codePointAt(0)))
    if (prev && prev.face === face && equivalent(prev.style,style) && prev.level === level &&
        (!sc || !prev.script || sc === prev.script)) {
      prev.end = end
      prev.script ||= sc
    } else groups.push({start,end,style,face,level,script:sc,vertical})
  }
  return groups
}

function shape(part,text,offset,start,end,buffer,budget,path) {
  const {face,style,level} = part
  const vertical = part.vertical && !style.orientation
  const {font,upem} = face
  budget.shape(end-start,path)
  buffer.reset()
  // Context preserves Arabic joining across style changes. Only the selected
  // range produces glyphs. Never extend across a paragraph boundary.
  const a = start-offset, b = end-offset
  const prefix = part.script==='Arab' ? Math.min(16,a) : 0
  const suffix = part.script==='Arab' ? 16 : 0
  buffer.addText(text.slice(a-prefix,b+suffix),prefix,b-a)
  buffer.setLanguage(style.language)
  buffer.setDirection(vertical ? hb.Direction.TTB : level % 2 ? hb.Direction.RTL : hb.Direction.LTR)
  if (part.script && part.script !== 'other') buffer.setScript(part.script)
  buffer.guessSegmentProperties()
  hb.shape(vertical ? face.vertical.font : font,buffer)
  const output = buffer.getGlyphInfosAndPositions()
  if (prefix) for (const glyph of output) glyph.cluster -= prefix
  budget.shape(output.length,path)
  const scale = n => Math.round(n*style.size/upem)
  const starts = [...new Set(output.map(g=>g.cluster+start))].sort((a,b)=>a-b)
  const next = new Map(starts.map((c,i)=>[c,starts[i+1] ?? end]))
  let cursor = 0
  const glyphs = output.map(g=>{
    if (!g.codepoint) fail('layout','GLYPH_UNAVAILABLE',style.path+'/text',String(start+g.cluster))
    const before = scale(cursor)
    // Here x increases along the line, y increases toward the next line.
    // Keep contours upright. Convert origins back to page axes in place().
    const x = scale(cursor+(vertical ? -g.yOffset : g.xOffset))
    const y = -scale(vertical ? g.xOffset : g.yOffset)
    cursor += vertical ? -g.yAdvance : g.xAdvance
    if (!Number.isSafeInteger(cursor*style.size)) fail('layout','TEXT_RANGE',path)
    return {id:g.codepoint,start:start+g.cluster,end:next.get(start+g.cluster),x,y,advance:scale(cursor)-before}
  })
  const run = {start,end,level,span:style.index,font:face.id,advance:scale(cursor),glyphs}
  if (style.orientation) {
    const {ascender,descender} = font.hExtents()
    const center = scale((ascender+descender)/2)
    run.orientation = style.orientation
    if (run.orientation==='sideways') {
      for (const glyph of glyphs) glyph.y += center
    } else {
      const em = style.size, half = Math.round(em/2)
      const divisor = Math.max(cursor,upem)
      const across = v=>Math.round(v*em/divisor)
      const gap = Math.floor((em-across(cursor))/2)
      let before = 0
      for (const [i,g] of glyphs.entries()) {
        g.x = half+center+g.y
        g.y = half-gap-across(before+output[i].xOffset)
        g.advance = i===0 ? em : 0
        before += output[i].xAdvance
      }
      run.advance = em
      acrossScale.set(run,divisor)
    }
  }
  return run
}

// L2 acts on directional runs. HarfBuzz already ordered glyphs within each run.
function visualOrder(runs) {
  let max = 0, minOdd = Infinity
  for (const {level} of runs) {
    max = Math.max(max,level)
    if (level%2) minOdd = Math.min(level,minOdd)
  }
  for (let level=max;level>=minOdd;level--) {
    for (let i=0;i<runs.length;) {
      if (runs[i].level < level) { i++; continue }
      const from = i++
      while (i<runs.length && runs[i].level>=level) i++
      for (let a=from,b=i-1;a<b;a++,b--) [runs[a],runs[b]] = [runs[b],runs[a]]
    }
  }
  return runs
}

function commands(face,size,id,path,orientation,across) {
  const ops = []
  for (const {type,values} of face.font.glyphToJson(id)) {
    if (type==='Z' && ops.at(-1)?.[0]==='M') { ops.pop(); continue }
    const pts = values.map((v,i)=>{
      if (orientation==='sideways') return Math.round(values[i^1]*size/face.upem)
      return Math.round((i%2 ? -v : v)*size/(i%2 ? face.upem : across ?? face.upem))
    })
    ops.push([type,...pts])
    if (ops.length>8192) fail('layout','PATH_LIMIT',path)
  }
  return ops
}

function glyphShape(budget,face,style,run,g,path) {
  const across = acrossScale.get(run)
  const key = [run.font,style.size,g.id,run.orientation,across].join(':')
  return budget.addOutline(key,()=>commands(face,style.size,g.id,path,run.orientation,across),path)
}

// Pre-shape once to discover unsplittable clusters. Re-shape chosen fragments
// at real line boundaries and measure the same outlines that will be painted.
export function paragraph(text,offset,styles,options,budget,path,buffer) {
  const embedding = bidi.getEmbeddingLevels(text,options.direction==='auto' ? undefined : options.direction)
  const rtl = !!((embedding.paragraphs[0]?.level ?? Number(options.direction==='rtl'))%2)
  const vertical = options.writingMode==='vertical-rl'
  const groups = items(text,offset,styles,embedding.levels,path,vertical)
  const advances = new Map()
  const marks = options.punctuation==='compress' ? punctuationIndex(text,offset,vertical) : null
  const measure = (group,start,end)=>{
    const run = shape(group,text,offset,start,end,buffer,budget,path)
    while (styles[run.span].end<=start) run.span++
    return run
  }
  for (const group of groups) {
    const run = measure(group,group.start,group.end)
    if (run.orientation) {
      advances.set(run.start-offset,run.advance)
      continue
    }
    marks?.add(run,group.style.size,g=>glyphShape(budget,group.face,group.style,run,g,path))
    for (const glyph of run.glyphs) {
      const i = glyph.start-offset
      advances.set(i,(advances.get(i)??0)+glyph.advance)
    }
  }
  const prefix = [0], stops = []
  const savings = marks?.savings()
  for (let i=0;i<text.length;i++) prefix.push(prefix[i]+(advances.get(i)??0))
  for (const {position} of rules.breaks(text)) {
    if (position !== text.length && !advances.has(position)) continue
    let end = position
    while (end && text[end-1]===' ') end--
    stops.push({end,next:position})
  }
  if (!text.length) stops.push({end:0,next:0})
  let first = 0, gi = 0, from = 0
  let failedWidth = 0
  function fit(width) {
    if (width <= failedWidth) return
    let last = first-1
    for (let i=first;i<stops.length;i++) {
      const end = stops[i].end
      const estimate = prefix[end]-prefix[from]-(savings?.(from,end) ?? 0)
      // The first estimate beyond the edge may still fit after boundary shaping.
      last = i
      if (estimate>width) break
    }
    while (gi<groups.length && groups[gi].end<=from+offset) gi++
    for (let i=last;i>=first;i--) {
      const {end,next} = stops[i]
      const runs = []
      for (let j=gi;j<groups.length && groups[j].start<end+offset;j++) {
        const part = groups[j]
        runs.push(measure(part,Math.max(part.start,offset+from),Math.min(part.end,offset+end)))
      }
      let advance = 0, left = 0, right = 0, top = 0, bottom = 0
      for (const run of visualOrder(runs)) {
        run.x = advance
        const style = styles[run.span]
        const face = style.faces.find(f=>f.id===run.font)
        for (const g of run.glyphs) {
          const ref = glyphShape(budget,face,style,run,g,path)
          g.ref = ref
          if (!ref) {
            const raw = text.slice(g.start-offset,g.end-offset)
            if (!/^\s+$/u.test(raw) && !(g.advance===0 && joiningControl.test(raw))) {
              fail('layout','NO_OUTLINE',style.path+'/text')
            }
            continue
          }
          const [x0,y0,x1,y1] = ref.bounds
          const [l,t,r,b] = vertical ? [y0,-x1,y1,-x0] : ref.bounds
          left = Math.min(left,advance+g.x+l)
          right = Math.max(right,advance+g.x+r)
          top = Math.min(top,g.y+t)
          bottom = Math.max(bottom,g.y+b)
        }
        advance += run.advance
      }
      const used = Math.max(right,advance)-left
      const line = {start:offset+from,end:offset+end,consumedTo:offset+next,direction:vertical?'ttb':rtl?'rtl':'ltr',
        inset:-left,advance,used,runs}
      if (marks || options.align==='justify') adjustSpacing(line,text,offset,styles,options,width,next===text.length)
      if (line.used>width) continue
      if (top < -options.baseline || bottom > options.lineHeight-options.baseline) {
        fail('layout','INK_OVERFLOW',path+'/baseline',String(offset+from))
      }
      from = next
      first = i+1
      failedWidth = 0
      return line
    }
    failedWidth = width
  }
  return {fit,done:()=>first===stops.length,
    checkpoint:()=>[first,gi,from,failedWidth],
    restore:state=>{[first,gi,from,failedWidth]=state}}
}

export const newBuffer = ()=>new hb.Buffer()
