import { compileStream } from './stream.mjs'
import { checkFlow, paginate } from './flow.mjs'
import { translatePath } from './path.mjs'
import { fail } from './error.mjs'
import { iteration, tracks } from './iteration.mjs'
import { dynamic, dimensions, binding, fields, identifier, integer, record, repeat, tuple } from './core.mjs'
import { compileNode } from './nodes.mjs'
import { meter } from './values.mjs'

const fact = { record: { width:'int', height:'int', pages:'int', contentPages:'int' } }
const box = { record: { width:'int', height:'int' } }

function geometry(layout, path, editorial, env) {
  if (!record(layout)) fail('compile', 'LAYOUT_KIND', path)
  if (editorial && layout.kind==='flow') return checkFlow(layout,path)
  if (layout.kind === 'single') {
    fields(layout, path, ['kind'])
    return layout
  }
  if (layout.kind === 'windows') {
    fields(layout, path, ['kind','windows'])
    if (!Array.isArray(layout.windows) || !layout.windows.length || layout.windows.length > 512) {
      fail('compile', 'WINDOWS', path + '/windows')
    }
    layout.windows.forEach((v,i) => {
      const key = path + '/windows/' + i
      tuple(v, key, 4)
      integer(v[2], key + '/2')
      integer(v[3], key + '/3')
    })
    return layout
  }
  if (layout.kind !== 'grid') fail('compile', 'LAYOUT_KIND', path + '/kind')
  fields(layout, path, ['kind','columns','rows','padding','gap'], ['pageMultiple'])
  if (Object.hasOwn(layout,'pageMultiple')) integer(layout.pageMultiple,path + '/pageMultiple',1,32)
  if (env[dynamic]) {
    const count = name=>binding(layout[name],'int',env,path+'/'+name,n=>n>=1 && n<=256)
    const columns = count('columns'), rows = count('rows')
    const padding = dimensions(layout.padding,4,env,path+'/padding')
    const gap = dimensions(layout.gap,2,env,path+'/gap')
    return {kind:'grid',pageMultiple:layout.pageMultiple,resolve:frame=>({
      columns:columns(frame),rows:rows(frame),padding:padding(frame),gap:gap(frame)
    })}
  }
  integer(layout.columns, path + '/columns', 1, 256)
  integer(layout.rows, path + '/rows', 1, 256)
  tuple(layout.padding, path + '/padding', 4)
  tuple(layout.gap, path + '/gap', 2)
  return layout
}

export function compileOutput(output, root, path, ids, extras, viewType) {
  const stream = !!viewType && output?.layout?.kind==='stream'
  const grid = !!extras?.bindings && output?.layout?.kind==='grid'
  fields(output, path, ['id','width','height','layout','body'], ['repeat','after','background',...(grid || stream ? ['empty'] : [])])
  const { id, after = [] } = output
  if (!identifier(id)) fail('compile', 'OUTPUT_ID', path + '/id')
  if (!Array.isArray(after) || !after.every(identifier) || new Set(after).size !== after.length) {
    fail('compile', 'AFTER', path + '/after')
  }
  const env = { root, facts:{ record:Object.fromEntries(after.map(key => [key, fact])) } }
  if (extras?.bindings) env[dynamic] = extras.bindings
  if (viewType) env.views = viewType
  const layout = stream ? output.layout : geometry(output.layout, path + '/layout',extras?.editorial,env)
  const flow = layout.kind==='flow'
  if (flow && (output.body?.kind!=='story' || Object.hasOwn(output.body,'when'))) fail('compile','FLOW_BODY',path+'/body')
  const pageType = flow || grid || stream ? {page:{record:{number:'int',label:'string',first:'bool',even:'bool'}}} : {}
  if (stream && !Object.hasOwn(output,'repeat')) fail('compile','REQUIRED',path+'/repeat')
  if ((layout.kind === 'grid' || stream) !== Object.hasOwn(output,'repeat')) fail('compile', 'GRID_REPEAT', path)
  const dim = name => binding(output[name], 'int', env, path + '/' + name, n => n > 0 && n <= 10000000)
  const widthOf = dim('width'), heightOf = dim('height')
  const loop = layout.kind === 'grid' && (grid ? iteration : repeat)(output.repeat, env, path + '/repeat')
  const background = Object.hasOwn(output,'background') &&
    compileNode(output.background, { ...env, ...pageType, box }, path + '/background', ids, extras)
  const empty = grid && Object.hasOwn(output,'empty') &&
    compileNode(output.empty, { ...env, ...pageType, box }, path + '/empty', ids, extras)
  const body = stream ? compileStream(output,env,path,ids,extras) : compileNode(output.body, { ...(loop ? loop.inner : env), ...pageType, box }, path + '/body', ids, extras, flow)
  return { id, after, path, produce(root, facts, budget,views) {
    const frame = { root, facts:Object.fromEntries(after.map(k => [k, facts.get(k)])), [meter]:budget.meter }
    if (viewType) frame.views = views
    const width = widthOf(frame), height = heightOf(frame)
    const pages = [], trace = []
    let contentPages
    function page(index) {
      const ops = []
      const ctx = { id, page:index, left:0, top:0, trace, budget, groups:[], ops,
        emit(op) { budget.ops(1); ops.push(op) } }
      const numbering = flow || grid || stream ? {page:{number:index+1,label:String(index+1),first:index===0,even:index%2===1}} : {}
      const local = { ...frame,...numbering,box:{width,height} }
      if (background) background(ctx,local,0,0,[])
      return { ctx, ops,local }
    }
    if (stream) {
      contentPages = body(frame,width,height,budget,index=>{
        const {ctx,ops} = page(index)
        pages.push({width,height,ops})
        return ctx
      })
      const multiple = layout.pageMultiple ?? 1
      const padded = Math.ceil(contentPages/multiple)*multiple
      if (padded>(layout.maxPages ?? 512)) fail('layout','STREAM_PAGE_LIMIT',path+'/layout')
      budget.pages(padded-contentPages)
      while (pages.length<padded) pages.push({width,height,ops:[]})
    } else if (flow) {
      contentPages = paginate(layout,path,(i,state)=>{
        budget.pages(1)
        const {ctx,ops,local} = page(i)
        const override = i===0 ? layout.firstFrames : i%2===1 ? layout.evenFrames : undefined
        const overridePath = path+'/layout/'+(i===0 ? 'firstFrames' : 'evenFrames')
        body({...ctx,flow:state,override,overridePath},local,0,0,[])
        pages.push({width,height,ops})
        return state.fragment
      })
      // A rejected split can have inspected an extra page. Never expose it.
      if (pages.length>contentPages) {
        pages.length = contentPages
        while (trace.at(-1)?.page>=contentPages) trace.pop()
        budget.prune = true
      }
      const multiple = layout.pageMultiple ?? 1
      const padded = Math.ceil(contentPages/multiple)*multiple
      if (padded>(layout.maxPages ?? 512)) fail('layout','FLOW_PAGE_LIMIT',path+'/layout')
      budget.pages(padded-contentPages)
      while (pages.length<padded) pages.push({width,height,ops:[]})
    } else if (loop) {
      // Earlier profiles validate static space before expanding the source.
      // In 0.4 an empty list has no cells and never reads grid dimensions.
      const fixed = !grid && pageGrid(layout,width,height,path)
      const entries = loop.entries(frame,budget)
      const blank = entries.length===0
      if (blank && !empty) fail('layout','EMPTY_GRID',path)
      const slots = blank ? null : fixed || pageGrid(layout.resolve(frame),width,height,path)
      const count = blank ? 1 : Math.ceil(entries.length/slots.perPage)
      const multiple = layout.pageMultiple ?? 1
      const padded = Math.ceil(count / multiple) * multiple
      contentPages = count
      budget.pages(padded)
      for (let p = 0; p < count; p++) {
        const {ctx,ops,local:canvas} = page(p)
        if (blank) empty(ctx,canvas,0,0,[])
        const perPage = slots?.perPage ?? 0
        for (let i = 0; i < perPage && i+p*perPage < entries.length; i++) {
          const {local,key,sourceIndex} = entries[i+p*perPage]
          const {x,y,cell} = slots.at(i)
          if (grid) local.page = canvas.page
          try {
            body({ ...ctx, left:x, top:y }, { ...local, box:cell }, x, y, [key])
          } catch (error) {
            if (grid) error.sourceIndex ??= sourceIndex
            throw error
          }
        }
        pages.push({ width, height, ops })
      }
      while (pages.length < padded) pages.push({width,height,ops:[]})
    } else {
      const windows = layout.kind === 'windows' && layout.windows
      budget.pages(windows ? windows.length : 1)
      const {ctx,ops} = page(windows ? null : 0)
      body(ctx, { ...frame, box:{width,height} }, 0, 0, [])
      if (!windows) pages.push({ width, height, ops })
      else {
        const n = countOps(ops)
        budget.commands(countCommands(ops)*(windows.length-1),path)
        budget.ops(n * (windows.length - 1))
        for (const [x,y,w,h] of windows) {
          if (x+w > width || y+h > height) fail('layout','WINDOW_BOUNDS',path + '/layout/windows')
          pages.push({width:w,height:h,ops:translate(ops,x,y)})
        }
      }
    }
    return { pages, trace, summary:{width,height,pages:pages.length,contentPages:contentPages ?? pages.length} }
  }}
}

function pageGrid({columns,rows,padding:[l,t,r,b],gap:[dx,dy]},width,height,path) {
  const col = tracks(width-l-r,columns,dx,path+'/layout')
  const row = tracks(height-t-b,rows,dy,path+'/layout')
  return { perPage:columns*rows, at(i) {
    const a = i%columns, d = Math.floor(i/columns)
    return {x:l+col.offset(a),y:t+row.offset(d),cell:{width:col.size(a),height:row.size(d)}}
  }}
}

function countOps(ops) {
  return ops.reduce((n,op) => n + 1 + (op.ops ? countOps(op.ops) : 0), 0)
}

function countCommands(ops) {
  return ops.reduce((n,op) => n + (op.commands?.length ?? 0) + (op.ops ? countCommands(op.ops) : 0), 0)
}

// A window moves the coordinate system, including the brush. It never reflows.
function translate(ops, x, y) {
  return ops.map(op => {
    if (op.op === 'clip') return { ...op, x:op.x-x, y:op.y-y, ops:translate(op.ops,x,y) }
    if (op.op === 'path') return translatePath(op,-x,-y)
    if (op.op === 'image' || op.op === 'outline') return { ...op, x:op.x-x, y:op.y-y }
    if (op.op === 'layer') return { ...op, ops:translate(op.ops, x, y) }
    const fill = typeof op.fill === 'string' ? op.fill :
      { ...op.fill, x1:op.fill.x1-x, x2:op.fill.x2-x }
    return op.op === 'circle' ? { ...op, cx:op.cx-x, cy:op.cy-y, fill } :
      { ...op, x:op.x-x, y:op.y-y, fill }
  })
}
