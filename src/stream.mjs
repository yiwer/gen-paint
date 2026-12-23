import { binding, dimensions, fields, integer } from './core.mjs'
import { iteration } from './iteration.mjs'
import { compileRow, entry, register } from './rows.mjs'
import { DesignError, fail } from './error.mjs'

function shared(a,b) {
  let i=0
  while (i<a.length && i<b.length && a[i]===b[i]) i++
  return i
}

// Sequences yield leaves with ancestor identities. One lookahead leaf is
// sufficient to decide which footers must stay with the final fragment.
function sequence(owner,env,path,ids,extras,depth=0,output=owner.id) {
  if (depth>8) fail('compile','SECTION_DEPTH',path)
  if (depth) {
    fields(owner,path,['kind','id','repeat','body'],['header','footer','empty'])
    register(owner,ids,path)
  }
  const loop = iteration(owner.repeat,env,path+'/repeat')
  const decoration = key=>owner[key]===undefined ? null : compileRow(owner[key],env,path+'/'+key,ids,extras,true)
  const header = depth && decoration('header'), footer = depth && decoration('footer')
  const empty = owner.empty===undefined ? null : compileRow(owner.empty,env,path+'/empty',ids,extras)
  const nested = owner.body?.kind==='section'
  const child = nested ? sequence(owner.body,loop.inner,path+'/body',ids,extras,depth+1,output)
    : compileRow(owner.body,loop.inner,path+'/body',ids,extras)

  return function* expand(frame,keys,parents,budget,sourceIndex) {
    const group = depth ? {id:owner.id,path,keys,header,footer,frame,sourceIndex} : null
    const scopes = group ? [...parents,group] : parents
    const rows = loop.entries(frame,budget)
    let emitted = false
    for (const item of rows) {
      const nextKeys = [...keys,item.key]
      if (nested) {
        try { if (yield* child(item.local,nextKeys,scopes,budget,item.sourceIndex)) emitted = true }
        catch (error) {
          error.sourceIndex ??= item.sourceIndex
          error.instance ??= {output,page:null,node:owner.body.id,keys:nextKeys}
          throw error
        }
      } else {
        emitted = true
        yield {row:child,frame:item.local,keys:nextKeys,scopes,sourceIndex:item.sourceIndex}
      }
    }
    if (!emitted && empty) {
      emitted = true
      yield {row:empty,frame,keys,scopes,sourceIndex}
    }
    return emitted
  }
}

export function compileStream(output,env,path,ids,extras) {
  const layout = output.layout, at = path+'/layout'
  fields(layout,at,['kind','padding','gap'],['maxPages','pageMultiple'])
  if (layout.pageMultiple!==undefined) integer(layout.pageMultiple,at+'/pageMultiple',1,32)
  const max = layout.maxPages===undefined ? 512 : integer(layout.maxPages,at+'/maxPages',1,512)
  const padding = dimensions(layout.padding,4,env,at+'/padding')
  const spacing = binding(layout.gap,'int',env,at+'/gap',n=>n>=0 && n<=10000000)
  const expand = sequence(output,env,path,ids,extras)
  return (frame,width,height,budget,makePage)=>{
    const [left,top,right,bottom] = padding(frame), gap = spacing(frame)
    const w = width-left-right, limit = height-bottom
    if (w<1 || top>=limit) fail('layout','NO_SPACE',at)
    const source = expand(frame,[],[],budget)
    const advance = ()=>{
      const step = source.next()
      return step.done ? undefined : step.value
    }
    let current = advance()
    if (!current) fail('layout','EMPTY_STREAM',path)
    let ctx, y, pages=0, open=[]
    function start() {
      if (pages>=max) fail('layout','STREAM_PAGE_LIMIT',at)
      budget.pages(1)
      ctx = makePage(pages++)
      open = []
      y = top
    }
    function draw(measure,from=0,n=1,index=0) {
      if (y!==top) y += gap
      try { measure.draw(ctx,left,y,from,n,index) }
      catch (error) {
        if (measure.sourceIndex!==undefined) error.sourceIndex ??= measure.sourceIndex
        throw error
      }
      y += measure.size(n)
    }
    function close() {
      const active = open.pop()
      active.trace.box.height = y-active.trace.origin[1]
      active.trace.paintRange.to = ctx.ops.length
    }
    function measure(row,owner) {
      try { return {...row.measure(owner.frame,owner.keys,w,budget),sourceIndex:owner.sourceIndex} }
      catch (error) {
        error.instance ??= {output:output.id,page:null,node:row.id,keys:owner.keys}
        if (owner.sourceIndex!==undefined) error.sourceIndex ??= owner.sourceIndex
        throw error
      }
    }
    start()
    while (current) {
      const next = advance()
      const {row,scopes,keys,sourceIndex} = current
      const keep = shared(scopes,next?.scopes ?? [])
      for (const scope of scopes) {
        if (scope.header) scope.before ??= measure(scope.header,scope)
        if (scope.footer) scope.after ??= measure(scope.footer,scope)
      }
      const body = measure(row,current)
      let tail = 0
      for (let i=keep;i<scopes.length;i++) if (scopes[i].after) tail += gap+scopes[i].after.size(1)
      let from=0,index=0
      while (from<body.total) {
        let room = limit-y-(y===top ? 0 : gap)
        for (let i=open.length;i<scopes.length;i++) if (scopes[i].before) room -= scopes[i].before.size(1)+gap
        const remaining = body.total-from
        const n = body.size(remaining)+tail<=room ? remaining : Math.min(remaining-1,body.maxLines(room))
        if (n<1) {
          if (y===top) {
            const error = new DesignError('layout','ROW_TOO_TALL',row.path)
            error.instance = {output:output.id,page:ctx.page,node:row.id,keys}
            if (sourceIndex!==undefined) error.sourceIndex = sourceIndex
            throw error
          }
          while (open.length) close()
          start()
          continue
        }
        while (open.length<scopes.length) {
          const scope = scopes[open.length]
          const trace = entry(ctx,scope.id,scope.keys,left,y+(y===top?0:gap),w,0,scope.path)
          open.push({scope,trace})
          if (scope.before) draw(scope.before)
        }
        draw(body,from,n,index++)
        from += n
        if (from<body.total) {
          while (open.length) close()
          start()
        }
      }
      while (open.length>keep) {
        const footer = open.at(-1).scope.after
        if (footer) draw(footer)
        close()
      }
      current = next
    }
    return pages
  }
}
