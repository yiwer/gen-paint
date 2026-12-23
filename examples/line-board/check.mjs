import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {render,plan,fixture} from './render.mjs'
import {profile} from './contract.mjs'
import {encodeSVG} from 'gen-paint/paint'
const get=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)))
const design=get('board.design')
assert.deepEqual(design.schema,get('static-schema'))
assert.deepEqual(profile(design.schema.root),get('input.schema'))
const counts={dimensions:0,rows:0,icons:0,negative:0}
const select=(result,id)=>result.trace.filter(t=>t.visible&&t.node===id)
const visits=d=>d.network.patterns[d.installation.patternId].visits
function verify(d){
  const {widthUm:w,heightUm:h}=d.format
  const r=render(d)
  const page=r.paint.pages[0]
  assert.deepEqual(r.facts.board,{width:w,height:h,pages:1,contentPages:1})
  const ops=t=>page.ops.slice(t.paintRange.from,t.paintRange.to)
  const input=visits(d).toSorted((a,b)=>a.seq-b.seq)
  const current=input.findIndex(v=>v.id===d.installation.visitId)
  const names=r.trace.filter(t=>t.visible&&t.node==='name')
  assert.deepEqual(names.map(t=>t.keys[0]),input.map(v=>v.id))
  assert.deepEqual(select(r,'highlight').map(t=>t.keys[0]),[input[current].id])
  assert.equal(select(r,'directionText')[0].lines.length,13)
  assert.equal(select(r,'arrowInk').length,48)
  const [number]=select(r,'number')
  const [line]=number.lines
  assert.equal(line.end,4)
  assert.deepEqual(line.runs.map(s=>s.font),['route'])
  assert.equal(line.runs[0].glyphs.length,4)
  assert.ok(line.runs[0].glyphs.every(g=>g.y===line.baseline&&page.ops[g.op].op==='outline'))
  assert.equal(select(r,'rail').length,1)
  assert.deepEqual(Object.keys(design.resources).sort(),['bold','regular','route'])
  assert.ok(!JSON.stringify(design).match(/[\uE000-\uF8FF]/u))
  for(const t of r.trace)if(t.lines&&t.node!=='directionText')assert.equal(t.lines.length,1,t.node)
  const railLeft=Math.min(...select(r,'arrowInk').map(t=>t.origin[0]))
  let end=0
  for(const [i,t] of names.entries()){
    const v=input[i],s=d.network.stops[v.stopId]
    const [x,y]=t.inline.textBox
    assert.ok(y>=end&&y+t.box.height<=page.ops[3].y)
    end=y+t.box.height
    const right=x+t.lines[0].used
    assert.equal(t.lines[0].end,(s.name+'（'+s.road+'）').length)
    assert.ok(right<railLeft)
    assert.ok(Math.abs(x-w*190/921)<3)
    assert.equal(t.inline.textBox[2],Math.ceil(t.inline.natural*t.inline.scale/1000))
    assert.ok(t.inline.scale>=450&&t.inline.scale<=1250)
    const color=i<current?'#008DD6':i===current?'#0154A4':'#FFFFFF'
    const glyphs=ops(t).filter(op=>op.op==='outline')
    assert.ok(glyphs.length&&glyphs.every(op=>op.fill===color))
    const mark=select(r,'metro').find(z=>z.keys[0]===v.id)
    assert.equal(!!mark,s.metro)
    if(mark){
      assert.ok(right<mark.origin[0]&&mark.origin[0]+mark.box.width<railLeft)
      counts.icons++
    }
    if(i===current){
      const a=ops(select(r,'highlight')[0])[0]
      assert.ok(a.x<x&&a.x+a.width>=right&&a.y>=y&&a.y+a.height<=end)
      if(mark)assert.ok(a.x+a.width<mark.origin[0])
    }
    counts.rows++
  }
  assert.equal(select(r,'metro').length,input.filter(v=>d.network.stops[v.stopId].metro).length)
  counts.dimensions++
  return r
}
for(const name of ['reference','demo']){
  const d=fixture(name)
  const base=verify(d)
  assert.equal(encodeSVG(JSON.parse(JSON.stringify(base.paint)))[0],base.svg)
  visits(d).reverse()
  assert.equal(render(d).svg,base.svg)
  const original=plan.evaluateViews(d)
  for(let x=80;x<=120;x+=5) for(let y=80;y<=120;y+=5){
    d.format={widthUm:x*1950,heightUm:y*9200}
    verify(d)
    assert.deepEqual(plan.evaluateViews(d),original)
  }
  for(const [widthUm,heightUm] of [[156001,1103999],[233999,736001],[187056,903108],[194999,920001]]){
    d.format={widthUm,heightUm}
    verify(d)
  }
}
const loop=fixture('demo')
assert.equal(visits(loop)[7].stopId,visits(loop)[13].stopId)
loop.installation.visitId='v08'
loop.network.stops[visits(loop)[7].stopId].metro=true
verify(loop)
const long=fixture('reference')
const pattern=long.network.patterns[long.installation.patternId]
long.network.stops.extra={name:'天健天骄南苑公交首末站',road:'莲塘尾一路',metro:true}
pattern.visits=Array.from({length:36},(_,i)=>({seq:i+1,id:'v'+i,stopId:'extra'}))
for(const widthUm of [156000,195000,234000])for(const heightUm of [736000,920000,1104000]){
  long.format={widthUm,heightUm}
  long.installation.visitId=heightUm===736000?'v0':'v35'
  verify(long)
}
const multi=fixture('demo'),key=multi.installation.patternId
multi.network.patterns.other={lineId:'M326',visits:visits(multi).slice(0,3)}
multi.operations.byPattern.other={...multi.operations.byPattern[key],fareYuan:9}
multi.installation.patternId='other'
multi.installation.visitId='v03'
verify(multi)
for(const patch of [
  d=>d.format.widthUm=155999,d=>d.format.widthUm=234001,d=>d.format.heightUm=735999,d=>d.format.heightUm=1104001,
  d=>d.installation.visitId='missing',d=>visits(d)[2].id='v01',d=>visits(d)[0].stopId='missing',
  d=>visits(d)[2].seq=1,d=>d.operations.byPattern={},d=>d.operations.byPattern[key].first='28:00',
  d=>d.network.lines={},d=>d.installation.sheet=3,d=>d.format.extra=1,d=>visits(d).length=0,
  d=>d.network.stops.s01.name='天天天天天天天天天天天天天天天天',
  d=>visits(d).push(...visits(d))
]){
  const d=fixture('demo')
  patch(d)
  assert.throws(()=>render(d),{code:'BOARD_INPUT'})
  counts.negative++
}
console.log(JSON.stringify({...counts,bindings:plan.bindingPaths.length}))
