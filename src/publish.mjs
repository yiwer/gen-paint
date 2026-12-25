import { compileInline, compilePattern, compileVector } from './graphics.mjs'
import { componentSystem } from './components.mjs'
import { compileContentStack } from './rows.mjs'
import { compileNode } from './nodes.mjs'
import { createPlan } from './plan.mjs'
import { linkResources } from './resources.mjs'
import { fail } from './error.mjs'
import { dynamic, fields, binding, color, identifier } from './core.mjs'
import { pathBounds, translatePath, validatePath } from './path.mjs'
import { fontBook, withFonts } from './fonts.mjs'
import { compileStory } from './story.mjs'

/** Bind immutable bytes once. A URI is never dereferenced by this package. */
export function preparePublication(source, bytes = {}) {
  return createPlan(source, (manifest,editorial,definitions,ids,bindings,graphics) => {
    const assets = linkResources(manifest, bytes)
    const fonts = fontBook(assets)
    function extras(node, env, path, child, flowRoot) {
      if (graphics) {
        if (node.kind==='inline') return compileInline(node,env,path,fonts,child)
        if (node.kind==='vector') return compileVector(node,env,path)
        if (node.kind==='pattern') return compilePattern(node,env,path,(n,e,p)=>compileNode(n,e,p,ids,extras))
      }
      if (node.kind === 'story') return compileStory(node,env,path,fonts,child,editorial,flowRoot)
      if (node.kind === 'path') return compilePath(node,env,path)
      if (node.kind === 'image') return compileImage(node,env,path,assets)
      return components?.compileNode(node,env,path)
    }
    if (bindings?.version==='cel-core/0.3') {
      extras.contentStack = (node,env,path)=>compileContentStack(node,env,path,ids,extras)
    }
    extras.withFonts = work=>withFonts(fonts,work)
    extras.editorial = editorial
    extras.bindings = bindings
    extras.autoStory = (node,env,path)=>compileStory(node,env,path,fonts,null,true,false,true)
    const components = editorial ? componentSystem(definitions,(node,env,path)=>compileNode(node,env,path,ids,extras),bindings) : null
    components?.checkAll()
    return extras
  })
}

const dim = (node,env,path,key,min=0) =>
  binding(node[key],'int',env,path+'/'+key,n=>n>=min && n<=10000000)

function fit(ctx,box,path,x,y,right,bottom) {
  if (x < ctx.left || y < ctx.top || right > ctx.left+box.width || bottom > ctx.top+box.height) {
    fail('layout','OVERFLOW',path)
  }
}

function compilePath(node,env,path) {
  fields(node,path,['id','kind','commands','fill','fillRule','x','y'],['when','stroke'])
  const { commands,fillRule,stroke } = node
  const template = { op:'path',commands,fillRule,fill:'#000000',...(Object.hasOwn(node,'stroke') ? {stroke} : {}) }
  let strokeOf
  if (env[dynamic] && Object.hasOwn(node,'stroke')) {
    const at = path+'/stroke'
    fields(stroke,at,['color','width','join','cap'])
    const ink = binding(stroke.color,'string',env,at+'/color',color)
    const width = dim(stroke,env,at,'width',1)
    // Keep path syntax, join and cap checks shared with the Paint reader.
    template.stroke = {...stroke,color:'#000000',width:1}
    strokeOf = frame=>({...stroke,color:ink(frame),width:width(frame)})
  }
  validatePath(template,path,'compile')
  const fill = binding(node.fill,'string',env,path+'/fill',v=>color(v) || (v==='none' && !!stroke))
  const dx = dim(node,env,path,'x'), dy = dim(node,env,path,'y')
  return (ctx,frame,x,y) => {
    ctx.budget.commands(commands.length,path)
    const op = translatePath(template,x+dx(frame),y+dy(frame))
    op.fill = fill(frame)
    if (strokeOf) op.stroke = strokeOf(frame)
    fit(ctx,frame.box,path,...pathBounds(op))
    ctx.emit(op)
  }
}

function compileImage(node,env,path,assets) {
  fields(node,path,['id','kind','asset','fit','x','y','width','height'],['when'])
  if (!['contain','cover','stretch'].includes(node.fit)) fail('compile','IMAGE_FIT',path+'/fit')
  const ref = binding(node.asset,'string',env,path+'/asset',identifier)
  const lookup = (key,phase) => {
    if (assets.get(key)?.kind !== 'image') fail(phase,'IMAGE_REFERENCE',path+'/asset',key)
    return assets.get(key)
  }
  if (typeof node.asset === 'string') lookup(node.asset,'compile')
  const coords = ['x','y','width','height'].map((k,i)=>dim(node,env,path,k,Number(i>=2)))
  return (ctx,frame,x,y,_keys,entry) => {
    const [dx,dy,w,h] = coords.map(fn=>fn(frame))
    x += dx
    y += dy
    fit(ctx,frame.box,path,x,y,x+w,y+h)
    entry.imageBox = [x,y,w,h]
    const asset = ref(frame), source = lookup(asset,'evaluate')
    const cover = node.fit === 'cover'
    let width = w, height = h
    if (node.fit !== 'stretch') {
      const round = cover ? Math.ceil : n=>Math.max(1,Math.floor(n))
      if ((w*source.height > h*source.width) === cover) height = round(w*source.height/source.width)
      else width = round(h*source.width/source.height)
    }
    if (width > 10000000 || height > 10000000) fail('layout','IMAGE_RANGE',path)
    const op = {op:'image',asset,x:x+Math.floor((w-width)/2),y:y+Math.floor((h-height)/2),width,height}
    ctx.budget.addAsset(asset,source)
    if (cover) {
      ctx.budget.ops(1)
      ctx.emit({op:'clip',x,y,width:w,height:h,ops:[op]})
    } else ctx.emit(op)
  }
}
