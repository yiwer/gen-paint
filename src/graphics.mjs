import {alias,binding,color,dimensions,fields,integer,tuple} from './core.mjs'
import {fail} from './error.mjs'
import {validatePath,pathBounds} from './path.mjs'
import {compileText,place} from './story.mjs'
import {paragraph,newBuffer} from './shaping.mjs'

const length=(value,env,path,min=1,max=10000000)=>binding(value,'int',env,path,n=>n>=min&&n<=max)
const own=Object.hasOwn
function contained(ctx,x,y,path){
  if(x!==ctx.left||y!==ctx.top)fail('layout','OVERFLOW',path)
}
function childBox(draw,ctx,frame,x,y,width,height,keys){
  draw({...ctx,left:x,top:y},{...frame,box:{width,height}},x,y,keys)
}

// All metrics are measured in unscaled micrometres. Round origins down and
// relative coordinates up. Their sum stays inside the rounded occupied box.
function stretch(line,scale,budget,path){
  if(scale===1000)return
  const down=x=>Math.floor(x*scale/1000)
  const up=x=>Math.ceil(x*scale/1000)
  for(const run of line.runs){
    const origin=run.x+line.inset
    for(const g of run.glyphs){
      const start=origin+g.x
      g.x=down(start)-down(origin)
      g.advance=down(start+g.advance)-down(start)
      const ref=g.ref
      if(ref)g.ref=budget.addOutline('fit:'+ref.serial+':'+scale,()=>ref.value.map(cmd=>
        cmd.map((p,i)=>i%2?up(p):p)),path)
    }
    run.x=down(origin)-down(line.inset)
    run.advance=down(origin+run.advance)-down(origin)
  }
  line.advance=down(line.inset+line.advance)-down(line.inset)
  line.inset=down(line.inset)
  line.used=up(line.used)
}

export function compileInline(node,env,path,fonts,child){
  fields(node,path,['kind','id','spans','direction','align','baseline'],
    ['when','minScale','maxScale','textLimit','padding','background','before','after'])
  if(!['start','center','end'].includes(node.align))fail('compile','ALIGN',path+'/align')
  const material=compileText(node,env,path,fonts,true,false)
  const scale=key=>length(own(node,key)?node[key]:1000,env,path+'/'+key,100,4000)
  const min=scale('minScale'),max=scale('maxScale')
  const cap=own(node,'textLimit')&&length(node.textLimit,env,path+'/textLimit')
  const padding=dimensions(own(node,'padding')?node.padding:[0,0],2,env,path+'/padding')
  const bg=own(node,'background')&&child(node.background,path+'/background')
  function attachment(key){
    if(!own(node,key))return ()=>null
    const a=node[key],at=path+'/'+key
    fields(a,at,['width','height','body'],['gap','when','baseline'])
    const show=binding(own(a,'when')?a.when:true,'bool',env,at+'/when')
    const width=length(a.width,env,at+'/width'),height=length(a.height,env,at+'/height')
    const gap=length(own(a,'gap')?a.gap:0,env,at+'/gap',0)
    const base=own(a,'baseline')&&length(a.baseline,env,at+'/baseline',0)
    const draw=child(a.body,at+'/body')
    return (frame,baseline)=>{
      if(!show(frame))return null
      const w=width(frame),h=height(frame),space=gap(frame)
      const anchor=base?base(frame):null
      const top=base?baseline-anchor:Math.floor((frame.box.height-h)/2)
      if(anchor>h||top<0||top+h>frame.box.height)fail('layout','INLINE_ATTACHMENT',at)
      return {draw,w,h,top,extent:w+space}
    }
  }
  const before=attachment('before'),after=attachment('after')
  return (ctx,frame,x,y,keys,entry)=>{
    contained(ctx,x,y,path)
    const {width,height}=frame.box
    const low=min(frame),high=max(frame)
    if(low>high)fail('layout','INLINE_SCALE',path)
    const [l,r]=padding(frame)
    const {text,metrics,styles}=material(frame,ctx.budget)
    if(!text.length||text.includes('\n')||text.length>4096)fail('layout','INLINE_TEXT',path+'/spans')
    const a=before(frame,metrics.baseline),b=after(frame,metrics.baseline)
    const reserved=l+r+(a?.extent??0)+(b?.extent??0)
    const available=Math.min(width-reserved,cap?cap(frame):width)
    ctx.budget.line(path)
    const p=paragraph(text,0,styles,metrics,ctx.budget,path,newBuffer())
    const line=p.fit(Number.MAX_SAFE_INTEGER)
    if(!line||!p.done()||!line.used)fail('layout','INLINE_TEXT',path+'/spans')
    const natural=line.used
    const ratio=Math.min(high,Math.floor(available*1000/natural))
    if(ratio<low)fail('layout','INLINE_WIDTH',path,String(natural))
    stretch(line,ratio,ctx.budget,path)
    const rtl=line.direction==='rtl',left=rtl?b:a,right=rtl?a:b
    const total=reserved+line.used
    const spare=width-total
    const start=x+(node.align==='center'?Math.floor(spare/2):rtl===(node.align==='start')?spare:0)
    const band=start+(left?.extent??0)
    const paint=(part,cx)=>{
      if(part)childBox(part.draw,ctx,frame,cx,y+part.top,part.w,part.h,keys)
    }
    entry.inline={natural,scale:ratio,textBox:[band+l,y,line.used,height],occupied:[start,y,total,height]}
    if(bg)childBox(bg,ctx,frame,band,y,line.used+l+r,height,keys)
    paint(left,start)
    entry.lines=[line]
    entry.spanRanges=styles.map((s,i)=>[styles[i-1]?.end??0,s.end])
    place(line,{index:0,left:0,top:0,width:line.used},metrics,styles,ctx,band+l,y)
    paint(right,start+total-(right?.w??0))
  }
}

export function compileVector(node,env,path){
  fields(node,path,['kind','id','viewBox','fit','layers'],['when'])
  const [vx,vy,vw,vh]=tuple(node.viewBox,path+'/viewBox',4,-10000000)
  integer(vw,path+'/viewBox/2')
  integer(vh,path+'/viewBox/3')
  if(!['contain','stretch'].includes(node.fit))fail('compile','VECTOR_FIT',path+'/fit')
  if(!Array.isArray(node.layers)||!node.layers.length||node.layers.length>128)fail('compile','VECTOR_LAYERS',path+'/layers')
  const layers=node.layers.map((layer,i)=>{
    const at=path+'/layers/'+i
    fields(layer,at,['commands','fill','fillRule'],['stroke','when'])
    const {commands,fillRule,stroke}=layer
    const show=binding(own(layer,'when')?layer.when:true,'bool',env,at+'/when')
    const fill=binding(layer.fill,'string',env,at+'/fill',v=>color(v)||v==='none'&&!!stroke)
    let ink
    const template={op:'path',commands,fillRule,fill:'#000000'}
    if(own(layer,'stroke')){
      fields(stroke,at+'/stroke',['color','width','cap','join'])
      ink=binding(stroke.color,'string',env,at+'/stroke/color',color)
      template.stroke={...stroke,color:'#000000'}
    }
    validatePath(template,at,'compile')
    const [x0,y0,x1,y1]=pathBounds(template)
    if(x0<vx||x1>vx+vw||y0<vy||y1>vy+vh)fail('compile','VECTOR_BOUNDS',at)
    return (ctx,frame,x,y,w,h)=>{
      ctx.budget.take(1,at)
      if(!show(frame))return
      ctx.budget.commands(commands.length,at)
      const op={op:'path',fillRule,fill:fill(frame),commands:commands.map(cmd=>cmd.map((n,i)=>
        i===0?n:i%2?x+Math.round((n-vx)*w/vw):y+Math.round((n-vy)*h/vh)))}
      if(stroke){
        // Two rounded edges can lose one micrometre of stroke clearance.
        const [l,t,r,b]=pathBounds(op)
        const margin=Math.min(l-x,t-y,x+w-r,y+h-b)
        const limit=Math.floor(margin*(stroke.cap==='square'?Math.SQRT2:2))
        if(!limit)fail('layout','VECTOR_BOUNDS',at)
        const nominal=Math.max(1,Math.round(stroke.width*Math.min(w/vw,h/vh)))
        op.stroke={...stroke,color:ink(frame),width:Math.min(nominal,limit)}
      }
      const [a,b,c,d]=pathBounds(op)
      if(a<x||b<y||c>x+w||d>y+h)fail('layout','VECTOR_BOUNDS',at)
      ctx.emit(op)
    }
  })
  return (ctx,frame,x,y,keys,entry)=>{
    contained(ctx,x,y,path)
    const {width,height}=frame.box
    let w=width,h=height
    if(node.fit==='contain'){
      if(width*vh<=height*vw)h=Math.round(vh*width/vw)
      else w=Math.round(vw*height/vh)
    }
    if(!w||!h)fail('layout','NO_SPACE',path)
    x+=Math.floor((width-w)/2)
    y+=Math.floor((height-h)/2)
    entry.vectorBox=[x,y,w,h]
    for(const layer of layers)layer(ctx,frame,x,y,w,h)
  }
}

export function compilePattern(node,env,path,compile){
  fields(node,path,['kind','id','rows','columns','tileWidth','tileHeight','body'],['when','meta'])
  const count=k=>length(node[k],env,path+'/'+k,1,4096)
  const rows=count('rows'),columns=count('columns')
  const width=length(node.tileWidth,env,path+'/tileWidth'),height=length(node.tileHeight,env,path+'/tileHeight')
  if(own(node,'meta'))alias(node.meta,env,path+'/meta')
  const type={record:{row:'int',column:'int',index:'int',rows:'int',columns:'int'}}
  const draw=compile(node.body,node.meta?{...env,[node.meta]:type}:env,path+'/body')
  const offset=(room,n,i)=>n===1?Math.floor(room/2):Math.floor(room*i/(n-1))
  return (ctx,frame,x,y,keys)=>{
    contained(ctx,x,y,path)
    const nr=rows(frame),nc=columns(frame),w=width(frame),h=height(frame)
    if(nr*nc>4096)fail('layout','PATTERN_LIMIT',path)
    const dx=frame.box.width-w,dy=frame.box.height-h
    if(dx<nc-1||dy<nr-1)fail('layout','NO_SPACE',path)
    for(let row=0;row<nr;row++)for(let column=0;column<nc;column++){
      const meta={row,column,index:row*nc+column,rows:nr,columns:nc}
      const local=node.meta?{...frame,[node.meta]:meta}:frame
      childBox(draw,ctx,local,x+offset(dx,nc,column),y+offset(dy,nr,row),w,h,[...keys,row+','+column])
    }
  }
}
