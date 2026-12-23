import { alias, binding, dimensions, expression, fields, record } from './core.mjs'
import { fail } from './error.mjs'

const metaType = Object.freeze({ record:Object.freeze({
  sourceIndex:'int', index:'int', count:'int', first:'bool', last:'bool',
}) })

// Collection identity precedes selection. The same rule applies to paged
// outputs and nested repeats, even when a whole collection is filtered out.
export function iteration(spec, env, path) {
  fields(spec,path,['list','as','key'],['where','meta'])
  const { as, meta } = spec
  const list = expression(spec.list,env,path+'/list')
  if (!Object.hasOwn(list.type,'list')) fail('compile','EXPECTED_LIST',path+'/list')
  alias(as,env,path+'/as')
  const item = { ...env, [as]:list.type.list }
  const keyOf = expression(spec.key,item,path+'/key')
  if (keyOf.type!=='string' && !Object.hasOwn(keyOf.type,'id')) fail('compile','KEY_TYPE',path+'/key')
  const keep = Object.hasOwn(spec,'where') && binding(spec.where,'bool',item,path+'/where')
  if (Object.hasOwn(spec,'meta')) alias(meta,item,path+'/meta')

  return {
    inner:meta ? { ...item, [meta]:metaType } : item,
    entries(frame,budget) {
      const rows = list.eval(frame)
      budget.take(rows.length,path)
      const keys = [], seen = new Set(), entries = []
      const probe = { ...frame, [as]:undefined }
      let i = 0
      try {
        for (;i<rows.length;i++) {
          probe[as] = rows[i]
          const key = keyOf.eval(probe)
          if (!key.length || key.length>128) fail('evaluate','KEY_SIZE',path+'/key')
          if (seen.has(key)) fail('evaluate','DUPLICATE_OCCURRENCE',path+'/key',key)
          seen.add(key)
          keys.push(key)
        }
        for (i=0;i<rows.length;i++) {
          probe[as] = rows[i]
          if (keep && !keep(probe)) continue
          const sourceIndex = i, index = entries.length
          // Do not retain a copy of the entire lexical environment per row.
          entries.push({
            key:keys[i], sourceIndex,
            get local() {
              const row = rows[sourceIndex]
              if (!meta) return { ...frame, [as]:row }
              const count = entries.length
              return { ...frame, [as]:row, [meta]:{sourceIndex,index,count,first:index===0,last:index===count-1} }
            },
          })
        }
      } catch (error) {
        error.sourceIndex = i
        throw error
      }
      return entries
    },
  }
}

// Shared by paged and nested grids. Both the input and offsets include gaps.
export function tracks(length,count,gap,path) {
  const available = length-gap*(count-1)
  if (available<count) fail('layout','NO_SPACE',path)
  const base = Math.floor(available/count), rest = available%count
  return {
    size:i=>base+Number(i<rest),
    offset:i=>i*(base+gap)+Math.min(i,rest),
  }
}

function placement(layout,env,inner,path) {
  if (!record(layout)) fail('compile','LAYOUT_KIND',path)
  const length = (value,at,min,max=10000000,scope=env) =>
    binding(value,'int',scope,path+'/'+at,n=>n>=min && n<=max)
  if (layout.kind==='grid') {
    fields(layout,path,['kind','columns','gap'])
    const columns = length(layout.columns,'columns',1,256)
    const gap = dimensions(layout.gap,2,env,path+'/gap')
    return (frame,count)=>{
      const n = columns(frame), [dx,dy] = gap(frame)
      const col = tracks(frame.box.width,n,dx,path)
      const row = tracks(frame.box.height,Math.ceil(count/n),dy,path)
      return i=>{
        const a = i%n, b = Math.floor(i/n)
        return {x:col.offset(a),y:row.offset(b),box:{width:col.size(a),height:row.size(b)}}
      }
    }
  }
  if (layout.kind==='stack') fields(layout,path,['kind','axis'],['gap','size'])
  else if (layout.kind==='offset') fields(layout,path,['kind','axis','step'])
  else fail('compile','LAYOUT_KIND',path+'/kind')
  if (!['x','y'].includes(layout.axis)) fail('compile','AXIS',path+'/axis')
  const horizontal = layout.axis==='x'
  if (layout.kind==='offset') {
    const step = length(layout.step,'step',1)
    return frame=>{
      const delta = step(frame)
      return i=>horizontal ? {x:i*delta,y:0} : {x:0,y:i*delta}
    }
  }

  const gap = Object.hasOwn(layout,'gap') ? length(layout.gap,'gap',0) : ()=>0
  const size = Object.hasOwn(layout,'size') && length(layout.size,'size',1,10000000,inner)
  return (frame,count)=>{
    const {width,height} = frame.box
    const extent = horizontal ? width : height
    const spacing = gap(frame)
    const equal = !size && tracks(extent,count,spacing,path)
    let cursor = 0
    return (i,entry)=>{
      const start = cursor
      const value = size ? size(entry.local) : equal.size(i)
      if (start+value>extent) fail('layout','NO_SPACE',path)
      cursor += value+spacing
      return horizontal ? {x:start,y:0,box:{width:value,height}} : {x:0,y:start,box:{width,height:value}}
    }
  }
}

export function repeatNode(node,env,path,compile) {
  fields(node,path,['kind','id','repeat','layout','body'],['when','empty'])
  const loop = iteration(node.repeat,env,path+'/repeat')
  const allocate = placement(node.layout,env,loop.inner,path+'/layout')
  const body = compile(node.body,loop.inner,path+'/body')
  const empty = Object.hasOwn(node,'empty') && compile(node.empty,env,path+'/empty')
  return (ctx,frame,x,y,keys)=>{
    const entries = loop.entries(frame,ctx.budget)
    if (!entries.length) {
      if (empty) empty(ctx,frame,x,y,keys)
      return
    }
    const next = allocate(frame,entries.length)
    const cells = []
    let i = 0
    try {
      // Resolve every occupied slot before evaluating the first body.when.
      for (;i<entries.length;i++) {
        const cell = next(i,entries[i])
        cell.x += x
        cell.y += y
        const {box} = cell
        if (box && (cell.x<ctx.left || cell.y<ctx.top || cell.x+box.width>ctx.left+frame.box.width ||
            cell.y+box.height>ctx.top+frame.box.height)) fail('layout','OVERFLOW',path+'/layout')
        cells.push(cell)
      }
      for (i=0;i<entries.length;i++) {
        const {local,key} = entries[i]
        const {x:left,y:top,box} = cells[i]
        if (box) local.box = box
        body(box ? {...ctx,left,top} : ctx,local,left,top,[...keys,key])
      }
    } catch (error) {
      error.sourceIndex ??= entries[i].sourceIndex
      throw error
    }
  }
}
