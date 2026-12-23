import { dynamic, dimensions, fields, binding, color, integer, tuple, identifier } from './core.mjs'
import { fail } from './error.mjs'
import { paragraph, newBuffer } from './shaping.mjs'
export { fontBook } from './shaping.mjs'

const constant = value=>()=>value

function rectangles(list, path, min) {
  if (!Array.isArray(list) || list.length<min || list.length>64) fail('compile','TEXT_FRAMES',path)
  list.forEach((box,i)=>{
    const at = path+'/'+i
    tuple(box,at,4)
    integer(box[2],at+'/2')
    integer(box[3],at+'/3')
  })
}

function compileSpan(span,env,path,fonts,index,editorial,vertical) {
  fields(span,path,['text','fonts','language','size','fill'],editorial ? ['orientation'] : [])
  const orientation = span.orientation
  if (Object.hasOwn(span,'orientation') && (!vertical || !['upright','combine','sideways'].includes(orientation))) {
    fail('compile','ORIENTATION',path+'/orientation')
  }
  const {fonts:ids,language,size} = span
  if (!Array.isArray(ids) || !ids.length || ids.length>16 || !ids.every(identifier) ||
      new Set(ids).size!==ids.length) fail('compile','FONT_STACK',path+'/fonts')
  const faces = ids.map((id,i)=>{
    if (!fonts.has(id)) fail('compile','FONT_REFERENCE',path+'/fonts/'+i)
    return fonts.get(id)
  })
  if (typeof language!=='string' || language.length>63 || !/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(language)) {
    fail('compile','LANGUAGE',path+'/language')
  }
  const fontSize = env[dynamic] ? binding(size,'int',env,path+'/size',n=>n>0 && n<=1000000)
    : constant(integer(size,path+'/size',1,1000000))
  const content = binding(span.text,'string',env,path+'/text')
  const ink = binding(span.fill,'string',env,path+'/fill',color)
  return frame => {
    const text = content(frame)
    if (orientation==='combine' && !/^[0-9]{1,4}$/.test(text)) fail('layout','COMBINE_TEXT',path+'/text')
    if (orientation==='sideways' && (!/^[\x20-\x7e]{1,128}$/.test(text) || text.trim()!==text)) {
      fail('layout','SIDEWAYS_TEXT',path+'/text')
    }
    return {text,fill:ink(frame),faces,language,size:fontSize(frame),path,index,
      orientation:orientation==='upright' ? undefined : orientation}
  }
}

// Work in the story's local coordinate space. Only an entire line band is
// available for writing. Keep the widest interval and prefer the left in a tie.
function* bands(node,budget,path,exclusions,base=0) {
  const {frames,lineHeight} = node
  const axes = ([x,y,w,h])=>node.writingMode==='vertical-rl' ? [y,-x-w,h,w] : [x,y,w,h]
  const obstacles = exclusions.map(axes).sort((a,b)=>a[0]-b[0])
  for (const [index,[x,y,w,h]] of frames.map(axes).entries()) {
    for (let top=y;top+lineHeight<=y+h;top+=lineHeight) {
      budget.line(path)
      let a = x, left = x, width = 0
      for (const [l,t,bw,bh] of obstacles) {
        if (t>=top+lineHeight || t+bh<=top || l>=x+w || l+bw<=a) continue
        if (l-a>width) { left = a; width = l-a }
        a = Math.max(a,l+bw)
      }
      if (x+w-a>width) { left = a; width = x+w-a }
      if (width>0) yield {index:index+base,left,top,width}
    }
  }
}

export function place(line,slot,node,styles,ctx,x,y) {
  const {index,left,top,width} = slot
  const spare = width-line.used
  const alignRight = (line.direction==='rtl') === (node.align==='start' || node.align==='justify')
  const shift = node.align==='center' ? Math.floor(spare/2) : alignRight ? spare : 0
  line.frame = index
  const vertical = line.direction==='ttb'
  line.interval = vertical ? [x-top-node.lineHeight,y+left,node.lineHeight,width] : [x+left,y+top,width,node.lineHeight]
  line.baseline = vertical ? x-top-node.baseline : y+top+node.baseline
  const pen = (vertical ? y : x)+left+shift+line.inset
  for (const run of line.runs) {
    const origin = run.x+pen
    run.x = vertical ? line.baseline : origin
    run.y = vertical ? origin : line.baseline
    for (const glyph of run.glyphs) {
      const {x:u,y:v} = glyph
      glyph.x = run.x+(vertical ? -v : u)
      glyph.y = run.y+(vertical ? u : v)
      const { ref } = glyph
      delete glyph.ref
      glyph.op = ref ? ctx.ops.length : null
      if (ref) ctx.emit({op:'outline',ref:ctx.budget.publishOutline(ref),x:glyph.x,y:glyph.y,fill:styles[run.span].fill})
    }
  }
}

export function compileText(node,env,path,fonts,editorial,flowRoot) {
  const spanEnv = {...env}
  if (flowRoot) delete spanEnv.page
  const metric = key=>binding(node[key],'int',spanEnv,path+'/'+key,n=>n>=1 && n<=10000000)
  const height = node.kind==='inline' ? frame=>frame.box.height : env[dynamic] ? metric('lineHeight') : constant(integer(node.lineHeight,path+'/lineHeight'))
  const base = env[dynamic] ? metric('baseline') : constant(integer(node.baseline,path+'/baseline',1,node.lineHeight))
  if (env[dynamic] && typeof node.lineHeight==='number' &&
      typeof node.baseline==='number' && node.baseline>node.lineHeight) fail('compile','BASELINE_RANGE',path+'/baseline')
  const {writingMode='horizontal-tb'} = node
  if (!['horizontal-tb','vertical-rl'].includes(writingMode) ||
      (writingMode==='vertical-rl' && node.direction!=='auto')) fail('compile','WRITING_MODE',path+'/writingMode')
  if (!['ltr','rtl','auto'].includes(node.direction)) fail('compile','DIRECTION',path+'/direction')
  if (!(editorial && node.align==='justify') && !['start','end','center'].includes(node.align)) fail('compile','ALIGN',path+'/align')
  if (!Array.isArray(node.spans) || !node.spans.length || node.spans.length>256) fail('compile','SPANS',path+'/spans')
  const spans = node.spans.map((s,i)=>compileSpan(s,spanEnv,path+'/spans/'+i,fonts,i,editorial,writingMode==='vertical-rl'))
  function materialize(frame,budget) {
    const lineHeight = height(frame), baseline = base(frame)
    if (baseline>lineHeight) fail('layout','BASELINE_RANGE',path+'/baseline')
    const metrics = {...node,lineHeight,baseline}
    let length = 0
    const styles = spans.map(get => {
      const style = get(frame)
      length += style.text.length
      if (length>(flowRoot ? 200000 : 64000)) fail('layout','TEXT_LIMIT',path+'/spans')
      style.end = length
      return style
    })
    budget.shape(length,path)
    const text = styles.map(s=>s.text).join('')
    if (/[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u.test(text)) fail('layout','TEXT_CONTROL',path+'/spans')
    return {styles,text,length,metrics}
  }
  return materialize
}

export function compileStory(node,env,path,fonts,child,editorial,flowRoot,intrinsic=false) {
  fields(node,path,['kind','id','spans','frames','lineHeight','baseline','direction','align'],['when','exclusions','figures','writingMode',...(editorial ? ['punctuation'] : [])])
  if (Object.hasOwn(node,'punctuation') && !['normal','compress'].includes(node.punctuation)) fail('compile','PUNCTUATION',path+'/punctuation')
  if (!editorial || node.frames!=='box') rectangles(node.frames,path+'/frames',1)
  if (Object.hasOwn(node,'exclusions')) rectangles(node.exclusions,path+'/exclusions',0)
  const materialize=compileText(node,env,path,fonts,editorial,flowRoot)
  const {figures=[]} = node
  if (!Array.isArray(figures) || figures.length>32) fail('compile','FIGURES',path+'/figures')
  const floats = figures.map((item,i)=>{
    const at = path+'/figures/'+i
    fields(item,at,['image','gutter'])
    if (item.image?.kind!=='image') fail('compile','FIGURE_IMAGE',at+'/image')
    return {draw:child(item.image,at+'/image'),gutter:env[dynamic] ? dimensions(item.gutter,4,env,at+'/gutter') : constant(tuple(item.gutter,at+'/gutter',4))}
  })
  function* paragraphs({text,length,styles,metrics},budget) {
    if (!length) return
    const buffer = newBuffer()
    let offset = 0
    for (const part of text.split('\n')) {
      yield paragraph(part,offset,styles,metrics,budget,path,buffer)
      offset += part.length+1
    }
  }
  // The inline constraint is known. Resolve spans and shape exactly once.
  // Repeated headers reuse this result, never a mutated glyph or page origin.
  if (intrinsic) return (frame,budget)=>{
    const material = materialize(frame,budget)
    const {styles,metrics,length} = material
    const {width} = frame.box
    const lines = []
    for (const p of paragraphs(material,budget)) {
      while (!p.done()) {
        budget.line(path)
        const line = p.fit(width)
        if (!line) fail('layout','CELL_WIDTH',path+'/frames',String(lines.at(-1)?.consumedTo ?? 0))
        if (p.done() && line.consumedTo<length) line.consumedTo++
        lines.push(line)
      }
    }
    const lineHeight = metrics.lineHeight
    // A repeated heading can have many empty lines and emit no Paint ops.
    // Charge additional placements even when its shaped material is reused.
    let drawnThrough = 0
    return {count:lines.length,lineHeight,draw(ctx,x,y,entry,from,to) {
      entry.lines = []
      entry.spanRanges = styles.map((s,i)=>[styles[i-1]?.end ?? 0,s.end])
      entry.slice = [lines[from]?.start ?? length,lines[to-1]?.consumedTo ?? length]
      for (let i=from;i<Math.min(to,lines.length);i++) {
        if (i<drawnThrough) ctx.budget.line(path)
        const src = lines[i]
        const line = {...src,runs:src.runs.map(run=>({...run,glyphs:run.glyphs.map(g=>({...g}))}))}
        place(line,{index:0,top:(i-from)*lineHeight,left:0,width},metrics,styles,ctx,x,y)
        entry.lines.push(line)
      }
      drawnThrough = Math.max(drawnThrough,to)
    }}
  }
  return (ctx,frame,x,y,keys,entry) => {
    const frames = ctx.override ?? (node.frames==='box' ? [[0,0,frame.box.width,frame.box.height]] : node.frames)
    for (const [left,top,w,h] of frames) {
      if (left+x+w>ctx.left+frame.box.width || top+y+h>ctx.top+frame.box.height) fail('layout','OVERFLOW',ctx.override ? ctx.overridePath : path+'/frames')
    }
    const material = ctx.flow?.material ?? materialize(frame,ctx.budget)
    const {text,styles,length,metrics} = material
    entry.spanRanges = styles.map((s,i)=>[styles[i-1]?.end ?? 0,s.end])
    entry.lines = []
    const exclusions = [...(node.exclusions ?? [])]
    for (const {draw,gutter} of floats) {
      const image = draw(ctx,frame,x,y,keys)
      if (!image.visible) continue
      const [l,t,r,b] = gutter(frame)
      const [left,top,width,height] = image.imageBox
      exclusions.push([left-x-l,top-y-t,width+l+r,height+t+b])
    }
    const draw = (line,slot)=>{
      place(line,slot,metrics,styles,ctx,x,y)
      entry.lines.push(line)
      entry.paintRange.to = ctx.ops.length
    }
    if (ctx.flow) {
      ctx.flow.material = material
      ctx.flow.paragraphs ??= ()=>paragraphs(material,ctx.budget)
      ctx.flow.fragment = {entry,draw,columns:frames.map((box,i)=>
        bands({...metrics,frames:[box]},ctx.budget,path,exclusions,i))}
      return
    }
    const slots = bands({...metrics,frames},ctx.budget,path,exclusions)
    let progress = 0
    for (const p of paragraphs(material,ctx.budget)) {
      while (!p.done()) {
        const slot = slots.next().value
        if (!slot) fail('layout','TEXT_OVERFLOW',path+'/frames',String(progress))
        const line = p.fit(slot.width)
        if (!line) continue
        if (p.done() && line.consumedTo<length) line.consumedTo++
        draw(line,slot)
        progress = line.consumedTo
      }
    }
  }
}
