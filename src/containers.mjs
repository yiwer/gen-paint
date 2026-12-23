import { alias, binding, dimensions, expression, fields, record } from './core.mjs'
import { fail } from './error.mjs'

// Only a declared record parameter can authorize construction of an object.
// Each leaf remains an ordinary binding in the caller's lexical environment.
export function argument(source,type,env,path) {
  if (!record(source) || !Object.hasOwn(source,'fields')) return binding(source,type,env,path)
  if (!Object.hasOwn(type,'record')) fail('compile','BINDING_TYPE',path)
  fields(source,path,['fields'])
  const keys = Object.keys(type.record).sort()
  fields(source.fields,path+'/fields',keys)
  const parts = keys.map(k=>argument(source.fields[k],type.record[k],env,path+'/fields/'+k))
  return (frame,budget)=>{
    budget.take(keys.length+1,path)
    const out = Object.create(null)
    for (let i=0;i<parts.length;i++) out[keys[i]] = parts[i](frame,budget)
    return out
  }
}

export function scope(node,env,path,compile) {
  fields(node,path,['kind','id','value','as','body'],['when','empty'])
  const value = expression(node.value,env,path+'/value')
  const optional = Object.hasOwn(value.type,'optional')
  if (!optional && Object.hasOwn(node,'empty')) fail('compile','SCOPE_EMPTY',path+'/empty')
  alias(node.as,env,path+'/as')
  const inner = {...env,[node.as]:optional ? value.type.optional : value.type}
  const draw = compile(node.body,inner,path+'/body')
  const empty = optional && Object.hasOwn(node,'empty') && compile(node.empty,env,path+'/empty')
  return (ctx,frame,x,y,keys)=>{
    const item = value.eval(frame)
    if (item===null) {
      if (empty) empty(ctx,frame,x,y,keys)
    } else draw(ctx,{...frame,[node.as]:item},x,y,keys)
  }
}

export function tracks(node,env,path,compile) {
  fields(node,path,['kind','id','axis','children'],['when','padding','gap'])
  if (!['x','y'].includes(node.axis)) fail('compile','AXIS',path+'/axis')
  if (!Array.isArray(node.children) || !node.children.length || node.children.length>256)
    fail('compile','TRACK_CHILDREN',path+'/children')
  const horizontal = node.axis==='x'
  const has = k=>Object.hasOwn(node,k)
  const padding = dimensions(has('padding') ? node.padding : [0,0,0,0],4,env,path+'/padding')
  const gap = binding(has('gap') ? node.gap : 0,'int',env,path+'/gap',n=>n>=0 && n<=10000000)
  const children = node.children.map((item,i)=>{
    const at = path+'/children/'+i
    fields(item,at,['body'],['when','size','fr','min'])
    const has = k=>Object.hasOwn(item,k)
    if (has('size')===has('fr') || (has('size') && has('min'))) fail('compile','TRACK_SPEC',at)
    const dim = (k,max=10000000)=>binding(item[k],'int',env,at+'/'+k,n=>n>=1 && n<=max)
    const show = binding(has('when') ? item.when : true,'bool',env,at+'/when')
    const base = has('size') ? dim('size') : has('min') ? dim('min') : ()=>1
    const weight = has('fr') ? dim('fr',1000) : ()=>0
    return {show,base,weight,draw:compile(item.body,env,at+'/body')}
  })
  return (ctx,frame,x,y,keys)=>{
    ctx.budget.take(children.length,path)
    const [l,t,r,b] = padding(frame), space = gap(frame)
    const w = frame.box.width-l-r, h = frame.box.height-t-b
    if (w<1 || h<1 || x<ctx.left || y<ctx.top ||
        x+l+w>ctx.left+frame.box.width || y+t+h>ctx.top+frame.box.height)
      fail('layout','TRACK_BOUNDS',path)
    const active = []
    let free = horizontal ? w : h, total = 0
    for (const child of children) if (child.show(frame)) {
      const base = child.base(frame), weight = child.weight(frame)
      free -= base + (active.length ? space : 0)
      total += weight
      active.push({base,weight,draw:child.draw})
    }
    if (free<0) fail('layout','TRACK_BOUNDS',path)
    // Prefix rounding preserves the exact sum. 10^7 * 256 * 1000 fits a safe integer.
    let cursor = 0, prefix = 0, allocated = 0
    for (const {base,weight,draw} of active) {
      prefix += weight
      const end = total ? Math.floor(free*prefix/total) : 0
      const length = base + end - allocated
      const left = x+l+(horizontal ? cursor : 0), top = y+t+(horizontal ? 0 : cursor)
      const box = horizontal ? {width:length,height:h} : {width:w,height:length}
      draw({...ctx,left,top},{...frame,box},left,top,keys)
      allocated = end
      cursor += length + space
    }
  }
}
