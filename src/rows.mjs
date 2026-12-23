import { binding, dimensions, fields, identifier, integer, record } from './core.mjs'
import { iteration } from './iteration.mjs'
import { compileNode } from './nodes.mjs'
import { fail } from './error.mjs'

const box = {record:{width:'int',height:'int'}}
const inline = {record:{width:'int'}}
const length = (value,env,path,min=1)=>binding(value,'int',env,path,n=>n>=min && n<=10000000)

export function register(node,ids,path) {
  if (!identifier(node?.id) || ids.has(node.id)) fail('compile','NODE_ID',path)
  ids.add(node.id)
}

export function entry(ctx,node,keys,x,y,width,height,path) {
  ctx.budget.take(1,path)
  const paintRange = {groups:ctx.groups,from:ctx.ops.length,to:ctx.ops.length}
  const row = {output:ctx.id,page:ctx.page,node,keys,origin:[x,y],box:{width,height},visible:true,paintRange}
  if (ctx.instances) row.instances = ctx.instances
  ctx.trace.push(row)
  return row
}

// Fixed widths are resolved first. A shared cumulative boundary gives the
// remaining micrometres to fractional columns without independent rounding.
function distribute(cells,frame,room,path) {
  let parts = 0
  const widths = cells.map(cell=>{
    if (cell.fr) { parts += cell.fr; return 0 }
    const n = cell.width(frame)
    room -= n
    return n
  })
  if (room<0) fail('layout','NO_SPACE',path)
  let before = 0, weights = 0
  for (const [i,cell] of cells.entries()) {
    if (!cell.fr) continue
    weights += cell.fr
    const end = Math.floor(room*weights/parts)
    if (end<=before) fail('layout','NO_SPACE',path+'/'+i+'/width')
    widths[i] = end-before
    before = end
  }
  return widths
}

export function compileRow(row,env,path,ids,extras,decoration=false) {
  fields(row,path,['kind','id','cells'],['gap','padding','minHeight','background','split'])
  if (row.kind!=='row') fail('compile','STREAM_ROW',path+'/kind')
  register(row,ids,path)
  const split = row.split==='lines'
  if (row.split!==undefined && (row.split!=='avoid' && !split || split && decoration)) {
    fail('compile','ROW_SPLIT',path+'/split')
  }
  const padding = row.padding===undefined ? ()=>[0,0,0,0] : dimensions(row.padding,4,env,path+'/padding')
  const gap = length(row.gap===undefined ? 0 : row.gap,env,path+'/gap',0)
  const minimum = length(row.minHeight===undefined ? 1 : row.minHeight,env,path+'/minHeight')
  const paintEnv = {...env,box}
  const background = row.background===undefined ? null : compileNode(row.background,paintEnv,path+'/background',ids,extras)
  if (!Array.isArray(row.cells) || !row.cells.length || row.cells.length>64) fail('compile','CELLS',path+'/cells')
  const cells = row.cells.map((cell,i)=>{
    const at = path+'/cells/'+i
    fields(cell,at,['width','height','body'])
    const {width,height,body} = cell
    const spec = {path:at+'/body'}
    if (record(width) && Object.hasOwn(width,'fr')) {
      fields(width,at+'/width',['fr'])
      spec.fr = integer(width.fr,at+'/width/fr',1,1024)
    } else spec.width = length(width,env,at+'/width')
    if (height==='auto') {
      if (body?.kind!=='story' || body.frames!=='box' || (body.writingMode ?? 'horizontal-tb')!=='horizontal-tb' ||
          ['when','exclusions','figures'].some(k=>Object.hasOwn(body,k))) fail('compile','AUTO_STORY',spec.path)
      register(body,ids,spec.path)
      spec.id = body.id
      spec.measure = extras.autoStory(body,{...env,box:inline},spec.path)
    } else {
      if (split) fail('compile','ROW_SPLIT',at+'/height')
      if (height!=='fill') spec.height = length(height,env,at+'/height')
      spec.draw = compileNode(body,paintEnv,spec.path,ids,extras)
    }
    return spec
  })

  return {id:row.id,path,measure(frame,keys,width,budget) {
    budget.cells(cells.length,path+'/cells')
    const [l,t,r,b] = padding(frame), space = gap(frame), min = minimum(frame)
    const widths = distribute(cells,frame,width-l-r-space*(cells.length-1),path+'/cells')
    let offset = l, height = 1, bands = 1, step = 0
    const content = cells.map((spec,i)=>{
      const w = widths[i], left = offset
      offset += w+space
      if (spec.measure) {
        const text = spec.measure({...frame,box:{width:w}},budget)
        if (split && step && step!==text.lineHeight) fail('layout','ROW_LINE_HEIGHT',spec.path+'/lineHeight')
        step = text.lineHeight
        bands = Math.max(bands,text.count)
        height = Math.max(height,text.lineHeight*text.count)
        return {spec,w,left,text}
      }
      const fixed = spec.height?.(frame)
      height = Math.max(height,fixed ?? 1)
      return {spec,w,left,fixed}
    })
    const total = split ? bands : 1
    const size = n=>Math.max(min,t+b+(split ? n*step : height))
    return {total, size, path, maxLines(room) {
      if (room<min) return 0
      return split ? Math.max(0,Math.floor((room-t-b)/step)) : Number(room>=size(1))
    },draw(ctx,x,y,from,n,index) {
      const h = size(n)
      const line = entry(ctx,row.id,keys,x,y,width,h,path)
      line.fragment = {index,first:from===0,last:from+n===total}
      const child = {...ctx,left:x,top:y}
      if (background) background(child,{...frame,box:{width,height:h}},x,y,keys)
      for (const {spec,w,left,text,fixed} of content) {
        const cx = x+left, cy = y+t, cellHeight = fixed ?? h-t-b
        if (text) {
          const tr = entry(ctx,spec.id,keys,cx,cy,w,cellHeight,spec.path)
          text.draw(ctx,cx,cy,tr,from,split ? from+n : text.count)
          tr.paintRange.to = ctx.ops.length
        } else {
          spec.draw({...ctx,left:cx,top:cy},{...frame,box:{width:w,height:cellHeight}},cx,cy,keys)
        }
      }
      line.paintRange.to = ctx.ops.length
    }}
  }}
}

// Within a finite box, content height uses the same row measurement as a
// stream. Only the output owns pagination. No nested stack can append pages.
export function compileContentStack(node,env,path,ids,extras) {
  fields(node,path,['kind','id','layout','repeat','body'],['when','empty'])
  const {layout} = node
  fields(layout,path+'/layout',['kind','axis','size'],['gap'])
  if (layout.kind!=='stack' || layout.axis!=='y') fail('compile','CONTENT_STACK',path+'/layout')
  const loop = iteration(node.repeat,env,path+'/repeat')
  const gap = length(layout.gap===undefined ? 0 : layout.gap,env,path+'/layout/gap',0)
  const row = compileRow(node.body,loop.inner,path+'/body',ids,extras,true)
  const empty = node.empty===undefined ? null : compileNode(node.empty,env,path+'/empty',ids,extras)
  return (ctx,frame,x,y,keys)=>{
    const entries = loop.entries(frame,ctx.budget)
    if (!entries.length) {
      if (empty) empty(ctx,frame,x,y,keys)
      return
    }
    const {width,height} = frame.box, spacing = gap(frame)
    if (x<ctx.left || x+width>ctx.left+width || y<ctx.top) fail('layout','OVERFLOW',path+'/layout')
    const slots = []
    let i = 0
    try {
      for (;i<entries.length;i++) {
        const {local,key} = entries[i]
        const item = row.measure(local,[...keys,key],width,ctx.budget)
        const extent = item.size(1)
        if (y+extent>ctx.top+height) fail('layout','NO_SPACE',path+'/layout')
        slots.push({y,item})
        y += extent+spacing
      }
      for (i=0;i<slots.length;i++) slots[i].item.draw(ctx,x,slots[i].y,0,1,0)
    } catch (error) {
      error.sourceIndex ??= entries[i].sourceIndex
      throw error
    }
  }
}
