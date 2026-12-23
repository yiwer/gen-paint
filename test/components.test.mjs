import test from 'node:test'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
import assert from 'node:assert/strict'
import { componentSystem } from '../src/components.mjs'
import { compileNode } from '../src/nodes.mjs'
import { snapshot } from '../src/core.mjs'
import { meter } from '../src/values.mjs'

const expr = cel => ({cel})
const full = {start:0,end:0}
const rect = (id,fill='#112233') =>
  ({kind:'rect',id,x:0,y:0,width:expr('box.width'),height:expr('box.height'),fill})
const use = (id,component,args={}) => ({kind:'use',id,component,args})
const child = (body,horizontal=full,vertical=full) => ({body,horizontal,vertical})
const frame = (...children) => ({kind:'constraints',id:'layout',children})
const root = {record:{gap:'int',ink:'string',visible:'bool'}}
const box = {record:{width:'int',height:'int'}}

// Observe definition compilation and incoming call frames at the component boundary.
function plan(body,definitions={}) {
  const ids = new Set(), compiled = [], calls = []
  function compile(node,env,path) {
    const draw = compileNode(node,env,path,ids,system.compileNode)
    if (!/^\/components\/[^/]+\/body$/.test(path)) return draw
    compiled.push(path)
    return (ctx,scope,...rest) => {
      calls.push({stack:ctx.instances,box:scope.box,vars:Object.keys(scope).sort()})
      return draw(ctx,scope,...rest)
    }
  }
  const system = componentSystem(snapshot(definitions,'compile'),compile)
  system.checkAll()
  system.checkAll()
  const draw = compile(snapshot(body,'compile'),{root,box},'/body')
  function compose(input={}, {units=1000,expressions=10000,x=10,y=15}={}) {
    const ops = [], trace = []
    const budget = {meter:{remaining:expressions,sizes:new WeakMap()},take(n) {
      if ((units-=n)<0) throw new Error('No instance budget')
    }}
    const ctx = {left:10,top:15,groups:[],ops,trace,budget,id:'page',page:0,emit:op=>ops.push(op)}
    draw(ctx,{root:input,box:{width:100,height:80},[meter]:budget.meter},x,y,['row'])
    return {ops,trace}
  }
  return {compose,calls,compiled}
}

const theme = {
  Card:{params:{ink:'string',show:'bool'},body:use('stamp','Stamp',{shade:expr('props.ink'),on:expr('props.show')})},
  Stamp:{params:{shade:'string',on:'bool'},body:{...rect('ink',expr('props.shade')),when:expr('props.on')}},
}

test('component bodies compile once, rebind props, retain occurrence keys and isolate calls', () => {
  const p = plan(frame(
    child(use('one','Card',{ink:expr('root.ink'),show:expr('root.visible')}),{start:1,size:30}),
    child(use('two','Card',{ink:'#BBFF00',show:true}),{start:4,after:'one',end:2}),
  ),theme)
  const a = p.compose({ink:'#ABCDE0',visible:true})
  assert.deepEqual(a.ops,[
    {op:'rect',fill:'#ABCDE0',x:11,y:15,width:30,height:80},
    {op:'rect',fill:'#BBFF00',x:45,y:15,width:63,height:80},
  ])
  assert.deepEqual(p.calls.map(c=>c.stack),[['one'],['one','stamp'],['two'],['two','stamp']])
  assert.ok(p.calls.every(c=>c.vars.join(',')==='box,props'))
  assert.deepEqual(p.calls[3].box,{width:63,height:80})
  assert.deepEqual(a.trace.filter(t=>t.node==='ink').map(t=>t.keys),[['row'],['row']])
  const b = p.compose({ink:'#FF0000',visible:false})
  assert.deepEqual(b.ops,a.ops.slice(1))
  assert.deepEqual(p.compiled,['/components/Card/body','/components/Stamp/body'])
})

test('component calls share the expansion budget and CEL meter; failure does not poison reuse', () => {
  const p = plan(use('one','Card',{ink:'#AABBCC',show:true}),theme)
  assert.throws(()=>p.compose({}, {units:2}),/No instance budget/)
  assert.throws(()=>p.compose({}, {expressions:1}),{phase:'evaluate',code:'EXPR_BUDGET'})
  assert.equal(p.compose().ops.length,1)
})

test('unused definitions still require closed signatures, globally unique IDs and an acyclic call graph', () => {
  const reject = (defs,code,path) => assert.throws(()=>plan(rect('out'),defs),{phase:'compile',code,path})
  reject({A:{params:{},body:use('a','B')},B:{params:{},body:{...use('b','A'),when:false}}},
    'COMPONENT_CYCLE','/components/B/body/component')
  reject({A:{params:{},body:use('a','Unknown')}},'COMPONENT_REF','/components/A/body/component')
  reject({A:{params:{},body:rect('out')}},'NODE_ID','/body')
  reject({A:{params:{},body:rect('a')},B:{params:{},body:rect('a')}},'NODE_ID','/components/B/body')
  reject({'a~/b':{params:{},body:rect('a')}},'COMPONENT_NAME','/components/a~0~1b')
  reject({A:{params:{item:'number'},body:rect('a')}},'COMPONENT_PARAM','/components/A/params/item')
  for (const capture of ['root.ink','facts.book.width','row.ink','props.missing']) {
    reject({A:{params:{},body:rect('a',expr(capture))}},'EXPR_TYPE','/components/A/body/fill/cel')
  }
})

test('component depth is bounded even when the shared dependency was visited first', () => {
  const defs = {A0:{params:{},body:rect('base')}}
  for (let i=1;i<16;i++) defs['A'+i] = {params:{},body:use('via'+i,'A'+(i-1))}
  const p = plan(use('outer','A15'),defs)
  assert.equal(p.compose().ops.length,1)
  assert.equal(p.calls.at(-1).stack.length,16)
  defs.A16 = {params:{},body:use('tooDeep','A15')}
  assert.throws(()=>plan(rect('out'),defs),{phase:'compile',code:'COMPONENT_DEPTH',path:'/components/A16/body/component'})
})

test('component calls require exact arguments, including names that shadow Object.prototype', () => {
  const invalid = (args,code,path) => assert.throws(()=>plan(use('u','Card',args),theme),
    {phase:'compile',code,path:'/body/args/'+path})
  invalid({ink:'#000000'},'REQUIRED','show')
  invalid({ink:'#000000',show:true,extra:0},'UNKNOWN_FIELD','extra')
  invalid({ink:0,show:true},'LITERAL','ink')
  invalid({ink:'#000000',show:expr('root.gap')},'BINDING_TYPE','show')
  const p = plan(use('u','constructor',{['__proto__']:'#FFDDBB'}),{
    constructor:{params:{['__proto__']:'string'},body:rect('a',expr('props.__proto__'))},
  })
  assert.equal(p.compose().ops[0].fill,'#FFDDBB')
})

test('horizontal and vertical dependencies run independently and never reorder painting', () => {
  const p = plan(frame(
    child(rect('A'),{after:'B',start:expr('root.gap'),size:expr('box.width / 2')},{start:1,size:20}),
    child(rect('B'),{start:10,size:15},{after:'A',start:3,end:7}),
    child({...rect('hidden'),when:false},{end:3,size:12}),
    child(rect('D'),{after:'hidden',start:1,end:1},{end:2,size:10}),
  ))
  const {ops,trace} = p.compose({gap:5})
  assert.deepEqual(ops.map(o=>[o.x,o.y,o.width,o.height]),[
    [40,16,50,20],[20,39,15,49],[108,83,1,10],
  ])
  assert.deepEqual(trace.map(t=>t.node),['layout','A','B','hidden','D'])
  assert.equal(trace[3].visible,false)
  assert.throws(()=>p.compose({gap:26}),{phase:'layout',code:'CONSTRAINT_BOUNDS',path:'/body/children/0/horizontal'})
  assert.equal(p.compose({gap:25}).ops[0].x,60)
})

test('hidden children reserve space; every allocated box must fit before any child draws', () => {
  const p = plan(frame(
    child(use('first','Card',{ink:'#AABBCC',show:true})),
    child({...rect('hidden'),when:false},{start:50,end:50}),
  ),theme)
  assert.throws(()=>p.compose(),{phase:'layout',code:'CONSTRAINT_BOUNDS',path:'/body/children/1/horizontal'})
  assert.equal(p.calls.length,0)
  assert.throws(()=>plan(frame(child(rect('A')))).compose({}, {x:11}),
    {phase:'layout',code:'CONSTRAINT_BOUNDS',path:'/body/children/0/horizontal'})
  const nested = plan(frame(child({...rect('A'),width:25},{start:1,size:24})))
  assert.throws(()=>nested.compose(),{phase:'layout',code:'OVERFLOW',path:'/body/children/0/body'})
})

test('constraints reject ambiguous inputs, self references, missing siblings and cyclic chains', () => {
  const reject = (a,code) => assert.throws(()=>plan(frame(child(rect('x'),a))),{code,phase:'compile'})
  for (const a of [{},{start:1},{start:0,end:0,size:10},{after:'x',size:1,end:1}]) reject(a,'CONSTRAINT_AXIS')
  reject({start:1,end:2,after:'missing'},'CONSTRAINT_REF')
  reject({start:0,size:1,after:'x'},'CONSTRAINT_CYCLE')
  reject({start:0,size:0},'LITERAL')
  reject({size:20,end:-1},'LITERAL')
  reject({start:expr('root.ink'),size:10},'BINDING_TYPE')
  const p = frame(child(rect('A'),full,{after:'B',start:1,size:5}),child(rect('B'),full,{after:'A',start:1,size:5}))
  assert.throws(()=>plan(p),{code:'CONSTRAINT_CYCLE',phase:'compile',path:'/body/children/1/vertical/after'})
})

test('the 0.3 document in the spec publishes two distinct instances and reports the failing caller', () => {
  const fence = String.fromCharCode(96).repeat(3)
  const source = readFileSync(new URL('../spec/components.md',import.meta.url),'utf8')
  const doc = JSON.parse(source.split(fence+'json')[1].split(fence)[0])
  const prepared = preparePublication(doc)
  const first = prepared.compose()
  assert.equal(first.paint.version,'paint/0.2')
  const plates = first.trace.filter(entry=>entry.node==='plate')
  assert.deepEqual(plates.map(e=>e.instances),[['right'],['left']])
  assert.deepEqual(plates[0].origin,[50000,16000])
  assert.deepEqual(plates[0].box,{width:66000,height:20000})
  assert.equal(first.trace.find(e=>e.node==='right').instances,undefined)
  assert.deepEqual(first.paint.pages[0].ops.map(op=>op.fill),['#184B66','#FF8158'])
  doc.outputs[0].body.children[1].body.args.ink = 'red'
  assert.throws(()=>preparePublication(doc).compose(),error=>{
    assert.equal(error.path,'/components/Swatch/body/fill')
    assert.equal(error.code,'PROPERTY_RANGE')
    assert.deepEqual(error.instance.instances,['left'])
    return true
  })
  assert.deepEqual(prepared.compose(),first)
  assert.throws(()=>preparePublication({...doc,version:'design/0.2'}),{code:'UNKNOWN_FIELD',path:'/components'})
})
