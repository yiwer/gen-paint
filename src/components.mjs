import { argument, scope, tracks } from './containers.mjs'
import { dynamic, binding, fields, identifier, record } from './core.mjs'
import { fail } from './error.mjs'
import { meter, checkType } from './values.mjs'

// All edges point to prerequisites. Both the component graph and each set of
// sibling constraints have bounded vertex counts. Report the edge closing a cycle.
function schedule(nodes, cycle) {
  const done = new Set(), active = new Set()
  function visit(node, path) {
    if (done.has(node)) return
    if (active.has(node)) fail('compile',cycle,path)
    active.add(node)
    for (const edge of node.edges) visit(edge.target,edge.path)
    active.delete(node)
    done.add(node)
  }
  for (const node of nodes) visit(node)
  return done
}

function names(value, max, path, code) {
  if (!record(value) || Object.keys(value).length > max) fail('compile',code,path)
  const keys = Object.keys(value).sort()
  for (const key of keys) {
    if (!identifier(key)) fail('compile','COMPONENT_NAME',path+'/'+key.replaceAll('~','~0').replaceAll('/','~1'))
  }
  return keys
}

const box = Object.freeze({record:Object.freeze({width:'int',height:'int'})})

// Register every signature before compiling any body. A use captures a callable
// definition, never the caller's environment, data or current expansion budget.
export function componentSystem(definitions = {}, compile, bindings = null) {
  const types = bindings?.version==='cel-core/0.3' ? 'types/0.2' : 'types/0.1'
  const catalog = new Map()
  for (const name of names(definitions,64,'/components','COMPONENT_DEFINITIONS')) {
    const path = '/components/'+name
    const spec = definitions[name]
    fields(spec,path,['params','body'])
    const params = names(spec.params,32,path+'/params','COMPONENT_PARAMS')
    for (const key of params) {
      if (bindings) checkType(spec.params[key],path+'/params/'+key,types)
      else if (!['int','bool','string'].includes(spec.params[key])) fail('compile','COMPONENT_PARAM',path+'/params/'+key)
    }
    catalog.set(name,{path,spec,params,edges:[]})
  }

  let owner, checked = false
  function checkAll() {
    if (checked) return
    for (const def of catalog.values()) {
      owner = def
      const props = Object.freeze({record:def.spec.params})
      if (bindings) {
        // The record wrapper is synthetic. Report its aggregate limit at the real signature.
        try { checkType(props,def.path+'/params',types) }
        catch (error) {
          if (error.code!=='TYPE_INVALID') throw error
          fail('compile','TYPE_INVALID',def.path+'/params')
        }
      }
      def.draw = compile(def.spec.body,bindings ? {props,box,[dynamic]:bindings} : {props,box},def.path+'/body')
    }
    owner = undefined
    for (const def of schedule(catalog.values(),'COMPONENT_CYCLE')) {
      def.depth = 1
      for (const {target,path} of def.edges) {
        def.depth = Math.max(def.depth,1+target.depth)
        if (def.depth > 16) fail('compile','COMPONENT_DEPTH',path)
      }
    }
    checked = true
  }

  function compileNode(node,env,path) {
    if (bindings?.containers) {
      if (node.kind==='scope') return scope(node,env,path,compile)
      if (node.kind==='tracks') return tracks(node,env,path,compile)
    }
    if (node.kind === 'constraints') return constraints(node,env,path,compile)
    if (node.kind !== 'use') return
    fields(node,path,['kind','id','component','args'],['when'])
    const target = catalog.get(node.component)
    if (!target) fail('compile','COMPONENT_REF',path+'/component')
    if (owner) owner.edges.push({target,path:path+'/component'})
    fields(node.args,path+'/args',target.params)
    const read = bindings?.containers ? argument : binding
    const args = target.params.map(key => read(node.args[key],target.spec.params[key],env,path+'/args/'+key))
    return (ctx,frame,x,y,keys) => {
      const props = Object.create(null)
      for (let i=0;i<args.length;i++) props[target.params[i]] = args[i](frame,ctx.budget)
      const instances = [...(ctx.instances ?? []),node.id]
      target.draw({...ctx,instances},{props,box:frame.box,[meter]:frame[meter]},x,y,keys)
    }
  }
  return { compileNode, checkAll }
}

function axis(children,index,which,env,path) {
  const tracks = children.map((child,i) => {
    const spec = child[which], at = path+'/'+i+'/'+which
    fields(spec,at,[],['start','end','size','after'])
    const has = key => Object.hasOwn(spec,key)
    if (['start','end','size'].filter(has).length !== 2 || (has('after') && !has('start'))) {
      fail('compile','CONSTRAINT_AXIS',at)
    }
    const read = key => has(key) ? binding(spec[key],'int',env,at+'/'+key,
      n => n >= (key === 'size' ? 1 : 0) && n <= 10_000_000) : undefined
    return { i,at,start:read('start'),end:read('end'),size:read('size'),edges:[] }
  })
  for (const track of tracks) {
    const spec = children[track.i][which]
    if (!Object.hasOwn(spec,'after')) continue
    const path = track.at+'/after'
    if (!index.has(spec.after)) fail('compile','CONSTRAINT_REF',path)
    track.anchor = index.get(spec.after)
    track.edges.push({target:tracks[track.anchor],path})
  }

  const order = schedule(tracks,'CONSTRAINT_CYCLE')
  return (frame,extent,offset) => {
    const solved = new Array(tracks.length)
    for (const {i,at,start,end,size,anchor} of order) {
      const leading = start?.(frame), trailing = end?.(frame), length = size?.(frame)
      const base = anchor === undefined ? 0 : solved[anchor].limit
      const pos = start ? base + leading : extent - trailing - length
      const limit = size ? pos + length : extent - trailing
      if (pos < 0 || limit <= pos || offset+pos < 0 || offset+limit > extent || limit > extent) {
        fail('layout','CONSTRAINT_BOUNDS',at)
      }
      solved[i] = {pos,limit,size:limit-pos}
    }
    return solved
  }
}

function constraints(node,env,path,compile) {
  fields(node,path,['kind','id','children'],['when'])
  const at = path+'/children', {children} = node
  if (!Array.isArray(children) || children.length < 1 || children.length > 256) {
    fail('compile','CONSTRAINT_CHILDREN',at)
  }
  const index = new Map()
  const bodies = children.map((child,i) => {
    const here = at+'/'+i
    fields(child,here,['horizontal','vertical','body'])
    const draw = compile(child.body,env,here+'/body')
    index.set(child.body.id,i)
    return draw
  })
  const horizontal = axis(children,index,'horizontal',env,at)
  const vertical = axis(children,index,'vertical',env,at)

  return (ctx,frame,x,y,keys) => {
    // Resolve all geometry first. Visibility and paint order never affect allocation.
    const cols = horizontal(frame,frame.box.width,x-ctx.left)
    const rows = vertical(frame,frame.box.height,y-ctx.top)
    for (let i=0;i<bodies.length;i++) {
      const left = x+cols[i].pos, top = y+rows[i].pos
      const box = {width:cols[i].size,height:rows[i].size}
      bodies[i]({...ctx,left,top},{...frame,box},left,top,keys)
    }
  }
}
