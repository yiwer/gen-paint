import { fail } from './error.mjs'
import { alias, binding, color, dynamic, expression, fields, identifier, integer, record, repeat } from './core.mjs'
import { repeatNode } from './iteration.mjs'
import { alphabet, lettering } from './lettering.mjs'

function brush(fill, env, path) {
  if (record(fill) && fill.kind === 'linear') {
    fields(fill, path, ['kind','x1','x2','from','to'])
    if (env[dynamic]) {
      const x1 = binding(fill.x1,'int',env,path+'/x1',n=>n>=0 && n<=10000000)
      const x2 = binding(fill.x2,'int',env,path+'/x2',n=>n>=1 && n<=10000000)
      const from = binding(fill.from,'string',env,path+'/from',color)
      const to = binding(fill.to,'string',env,path+'/to',color)
      if (!record(fill.x1) && !record(fill.x2) && fill.x2<=fill.x1) fail('compile','GRADIENT_RANGE',path+'/x2')
      return (frame,x)=>{
        const a = x + x1(frame), b = x + x2(frame)
        if (a>=b || b>10000000) fail('layout','GRADIENT_RANGE',path+'/x2')
        return {kind:'linear',x1:a,x2:b,from:from(frame),to:to(frame)}
      }
    }
    integer(fill.x1, path + '/x1', 0)
    integer(fill.x2, path + '/x2', fill.x1 + 1)
    if (!color(fill.from) || !color(fill.to)) fail('compile', 'LITERAL', path)
    return (_, x) => {
      if (x + fill.x2 > 10000000) fail('layout','GRADIENT_RANGE',path + '/x2')
      return { ...fill, x1: x + fill.x1, x2: x + fill.x2 }
    }
  }
  return binding(fill, 'string', env, path, color)
}

const coordinates = Object.freeze({
  rect: ['x', 'y', 'width', 'height'],
  circle: ['cx', 'cy', 'r'],
  label: ['x', 'y', 'unit'],
})

function leaf(node, env, path) {
  const k = node.kind
  if (typeof k !== 'string' || !Object.hasOwn(coordinates, k)) fail('compile', 'NODE_KIND', path + '/kind')
  const keys = coordinates[k]
  fields(node, path, ['kind','id','fill', ...keys, ...(k === 'label' ? ['text'] : [])], ['when'])
  const shape = keys.map((name,i) => binding(node[name], 'int', env, path + '/' + name,
    n => n >= (i < 2 ? 0 : 1) && n <= 10000000))
  const ink = brush(node.fill, env, path + '/fill')
  const label = k === 'label' && binding(node.text, 'string', env, path + '/text')
  return (ctx, frame, x, y) => {
    const [a,b,w,h] = shape.map(f => f(frame))
    const fill = ink(frame, x)
    const left = x + a
    const top = y + b
    function fit(x0, y0, width, height) {
      if (x0 < ctx.left || y0 < ctx.top || x0 + width > ctx.left + frame.box.width ||
          y0 + height > ctx.top + frame.box.height) fail('layout', 'OVERFLOW', path)
    }
    if (k === 'rect') {
      fit(left, top, w, h)
      ctx.emit({ op:k, x:left, y:top, width:w, height:h, fill })
    } else if (k === 'circle') {
      fit(left-w, top-w, w*2, w*2)
      ctx.emit({ op:k, cx:left, cy:top, r:w, fill })
    } else {
      const text = label(frame)
      if (!text.length || text.length > 256 || [...text].some(c => !Object.hasOwn(alphabet, c))) {
        fail('layout', 'GLYPH_UNAVAILABLE', path + '/text')
      }
      fit(left, top, (text.length * 6 - 1) * w, 7 * w)
      lettering(text, left, top, w, fill, ctx.emit)
    }
  }
}

function letNode(node,env,path,child) {
  fields(node,path,['kind','id','bindings','body'],['when'])
  if (!Array.isArray(node.bindings) || !node.bindings.length || node.bindings.length>32) {
    fail('compile','LET_BINDINGS',path+'/bindings')
  }
  // Allocate one lexical frame per occurrence. The type of each definition
  // is known before checking subsequent definitions and the child.
  const scope = {...env}
  const bindings = node.bindings.map((item,i)=>{
    const at = path+'/bindings/'+i
    fields(item,at,['as','value'])
    alias(item.as,scope,at+'/as')
    const program = expression(item.value,scope,at+'/value')
    Object.defineProperty(scope,item.as,{value:program.type,enumerable:true})
    return {name:item.as,program}
  })
  const draw = child(node.body,scope,path+'/body')
  return (ctx,frame,x,y,keys)=>{
    const local = {...frame}
    for (const {name,program} of bindings) {
      Object.defineProperty(local,name,{value:program.eval(local),enumerable:true})
    }
    draw(ctx,local,x,y,keys)
  }
}

// Ownership is a tree. Occurrence paths are structured, never delimited strings.
export function compileNode(node, env, path, ids, extras, flowRoot=false) {
  if (!record(node) || !identifier(node.id) || ids.has(node.id)) fail('compile', 'NODE_ID', path)
  ids.add(node.id)
  const show = binding(Object.hasOwn(node, 'when') ? node.when : true, 'bool', env, path + '/when')
  let draw
  if (node.kind === 'group') {
    fields(node, path, ['kind','id','children'], ['when','opacity'])
    if (!Array.isArray(node.children)) fail('compile', 'CHILDREN', path + '/children')
    const children = node.children.map((n,i) => compileNode(n, env, path + '/children/' + i, ids, extras))
    const alpha = Object.hasOwn(node, 'opacity')
      ? binding(node.opacity, 'int', env, path + '/opacity', a => a >= 0 && a <= 1000) : undefined
    draw = (ctx, frame, x, y, keys) => {
      if (!alpha) {
        for (const child of children) child(ctx, frame, x, y, keys)
        return
      }
      const opacity = alpha(frame)
      const ops = []
      const inner = { ...ctx, groups:[...ctx.groups,ctx.ops.length], ops,
        emit: op => { ctx.budget.ops(1); ops.push(op) } }
      for (const child of children) child(inner, frame, x, y, keys)
      ctx.emit({ op: 'layer', opacity, ops })
    }
  } else if (extras?.contentStack && node.kind==='repeat' && node.layout?.size==='content') {
    draw = extras.contentStack(node,env,path)
  } else if (env[dynamic] && (node.kind==='repeat' || node.kind==='let')) {
    const compile = (child,scope,at)=>compileNode(child,scope,at,ids,extras)
    draw = (node.kind==='repeat' ? repeatNode : letNode)(node,env,path,compile)
  } else if (node.kind === 'repeat') {
    fields(node, path, ['kind','id','repeat','layout','body'], ['when'])
    fields(node.layout, path + '/layout', ['axis','step'])
    const { axis, step } = node.layout
    integer(step, path + '/layout/step')
    if (!['x','y'].includes(axis)) fail('compile', 'AXIS', path + '/layout/axis')
    const loop = repeat(node.repeat, env, path + '/repeat')
    const body = compileNode(node.body, loop.inner, path + '/body', ids, extras)
    draw = (ctx, frame, x, y, keys) => {
      loop.entries(frame, ctx.budget).forEach(({local,key},i) =>
        body(ctx, local, x + (axis === 'x' ? i * step : 0), y + (axis === 'y' ? i * step : 0), [...keys, key]))
    }
  } else draw = extras?.(node, env, path, (child, at)=>compileNode(child, env, at, ids, extras),flowRoot) ?? leaf(node, env, path)

  return (ctx, frame, x, y, keys) => {
    try {
      ctx.budget.take(1, path)
      const visible = show(frame)
      const paintRange = { groups:ctx.groups, from:ctx.ops.length, to:ctx.ops.length }
      const entry = { output:ctx.id, page:ctx.page, node:node.id, keys, visible, origin:[x,y], paintRange }
      if (extras?.editorial) {
        entry.box = { ...frame.box }
        if (ctx.instances) entry.instances = ctx.instances
      }
      ctx.trace.push(entry)
      if (visible) draw(ctx, frame, x, y, keys, entry)
      paintRange.to = ctx.ops.length
      return entry
    } catch (error) {
      error.instance ??= { output:ctx.id, page:ctx.page, node:node.id, keys, ...(ctx.instances ? {instances:ctx.instances} : {}) }
      throw error
    }
  }
}
