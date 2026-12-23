import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkType, checkData, compileExpr, sameType, meter } from '../src/values.mjs'
import { compareValues, sumValues } from '../src/scalars.mjs'

const vectors = JSON.parse(readFileSync(new URL('../conformance/scalar-vectors.json',import.meta.url)))
const { schema, expression, types, bindings, path } = vectors
const validate = (t,v)=>checkData(t,v,'',schema)
const compile = (src,scope=types)=>compileExpr(src,scope,path,expression)
const counted = remaining=>({...bindings,[meter]:{remaining,sizes:new WeakMap()}})

test('exchange vectors define accepted encodings, field presence and exact data error locations',()=>{
  assert.equal(vectors.version,'scalar-vectors/0.2')
  assert.equal(schema,'types/0.2')
  assert.equal(expression,'cel-core/0.3')
  validate({record:types},bindings)
  for (const [type,value] of vectors.valid) validate(type,value)
  for (const [type,value,code,at] of vectors.invalid) {
    assert.throws(()=>validate(type,value),{phase:'data',code,path:at})
  }
})

test('CEL scalar vectors enforce types, exact arithmetic and the cost of each evaluated branch',()=>{
  for (const c of vectors.cases) {
    if (c.error) {
      const [phase,code] = c.error
      assert.throws(()=>compile(c.source).eval(bindings),{phase,code,path},c.source)
      continue
    }
    const program=compile(c.source), frame=counted(c.cost)
    assert.deepEqual(program.type,c.type,c.source)
    assert.equal(program.eval(frame),c.value,c.source)
    assert.equal(frame[meter].remaining,0,c.source)
    assert.throws(()=>program.eval(counted(c.cost-1)),{phase:'evaluate',code:'EXPR_BUDGET',path},c.source)
  }
})

test('exact sums validate only the final value, independent of ordering and intermediate cancellation',()=>{
  for (const {type,values,value,error} of vectors.sums) {
    for (const val of values) validate(type,val)
    for (const list of [values,values.toReversed()]) {
      if (error) assert.throws(()=>sumValues(type,list,path),{phase:'evaluate',code:error,path})
      else assert.equal(sumValues(type,list,path),value)
    }
  }
  const n=Number.MAX_SAFE_INTEGER
  const large=Array(16384).fill(n)
  assert.equal(sumValues('int',[...large,12,...large.map(x=>-x)],path),12)
})

test('new declarations are closed, bounded and isolated even with cached frozen nested types',()=>{
  const money=Object.freeze({decimal:2,unit:'CNY'})
  const discount=Object.freeze({optional:money})
  const frozen=Object.freeze({record:Object.freeze({discount})})
  for (const t of [money,discount,frozen,'date']) {
    checkType(t,'',schema)
    assert.throws(()=>checkType(t),{phase:'compile',code:'TYPE_INVALID'})
    for (const version of ['cel-core/0.1','cel-core/0.2']) {
      assert.throws(()=>compileExpr('v',{v:t},path,version),{phase:'compile',code:'TYPE_INVALID',path:t===frozen?path+'/record/discount':path})
      assert.throws(()=>compileExpr('orValue(v,0)',{v:'int'},path,version),{code:'EXPR_SYNTAX'})
    }
  }
  for (const type of [
    {optional:null},{optional:discount},{optional:'date',max:1},{decimal:10,unit:'m'},
    {decimal:-1,unit:'m'},{decimal:'2',unit:'USD'},{decimal:2,unit:'1'},{decimal:2},
    {decimal:1.5,unit:'x'},{decimal:1,unit:'A',id:'B'},{decimal:0,unit:''},
    {map:'int',max:2,key:'date'},{map:'string',max:1,key:money},{map:'string',max:1,key:discount},
  ]) assert.throws(()=>checkType(type,'',schema),{phase:'compile',code:'TYPE_INVALID'})
  assert.throws(()=>checkType(frozen,path,'types/0.9'),{code:'UNSUPPORTED_VERSION',path})
  assert.throws(()=>compileExpr('1',{},path,'cel-core/0.9'),{code:'UNSUPPORTED_VERSION',path})
  let deep=discount
  for (let i=0;i<62;i++) deep=Object.freeze({list:deep,max:1})
  checkType(deep,'',schema)
  assert.throws(()=>checkType({optional:deep},'',schema),{code:'TYPE_INVALID'})
  const wide={record:Object.fromEntries(Array.from({length:2048},(_,i)=>['x'+i,discount]))}
  assert.throws(()=>checkType(wide,'',schema),{code:'TYPE_INVALID'})
})

test('canonical decimal encoding and safe endpoints hold across all scales',()=>{
  for (let decimal=0;decimal<=9;decimal++) {
    const type={decimal,unit:'kg'}
    const encode=digits=>decimal ? digits.slice(0,-decimal)+'.'+digits.slice(-decimal) : digits
    const maximum=encode('9007199254740991')
    const zero=encode('0'.repeat(decimal+1))
    for (const n of [maximum,'-'+maximum,zero]) {
      validate(type,n)
      const result=compile('v + -v',{v:type}).eval({v:n})
      assert.equal(result,zero)
      assert.equal(compile('string(-v)',{v:type}).eval({v:n}),n===zero ? zero : n===maximum ? '-'+maximum : maximum)
    }
    for (const n of [encode('9007199254740992'),'-'+zero,'0'+zero,'+'+maximum,maximum+'\n',
      ' 0','1e2','1.','-.1',1,null,'0'.repeat(1000)]) {
      assert.throws(()=>validate(type,n),{code:'DATA_TYPE'})
      assert.throws(()=>compile('v*2',{v:type}).eval({v:n}),{code:'FRAME_TYPE',path})
    }
    assert.equal(sameType(type,{unit:'kg',decimal}),true)
    assert.equal(sameType(type,{unit:'KG',decimal}),false)
    assert.equal(sameType(type,{unit:'kg',decimal:(decimal+1)%10}),false)
  }
})

test('strict proleptic dates cover century boundaries and compare without local time',()=>{
  for (const value of ['0004-02-29','1200-02-29','2400-02-29','0100-03-01','2025-01-31']) validate('date',value)
  for (const value of ['0100-02-29','2100-02-29','2023-02-29','2001-00-01','2001-13-01','2001-12-00',
    '2024-01-01T00:00:00Z','2024-01-01\n','２024-01-01',null,1]) {
    assert.throws(()=>validate('date',value),{code:'DATA_TYPE'})
    assert.throws(()=>compile('string(start)').eval({...bindings,start:value}),{code:'FRAME_TYPE',path})
  }
  for (const [type,ordered] of [
    ['int',[-10,-2,0,1,4]],
    ['date',['0099-12-31','0100-01-01','1999-12-31','2000-02-29']],
    [types.price,['-99.00','-2.00','0.00','2.00','10.00','100.00']],
    ['string',['0','A','a','😀','\uE000']],
  ]) for (const [i,a] of ordered.entries()) for (const [j,b] of ordered.entries()) {
    assert.equal(compareValues(type,a,b),Math.sign(i-j))
  }
  assert.throws(()=>compile("'a' < 'b'"),{code:'EXPR_TYPE'})
})

test('optional values distinguish absent keys, null, falsy values, malformed values and typed collections',()=>{
  const list={list:types.price,max:2}
  const dict={map:{optional:list},key:'string',max:3}
  const scope={d:dict,defaults:list}
  const env={d:{none:null,empty:[],some:['0.10']},defaults:['1.00']}
  validate({record:scope},env)
  assert.equal(compile("present(d['none'])",scope).eval(env),false)
  assert.equal(compile("present(d['empty'])",scope).eval(env),true)
  assert.deepEqual(compile("orValue(d['empty'], defaults)",scope).eval(env),[])
  assert.equal(compile("orValue(d['none'],defaults)[0]",scope).eval(env),'1.00')
  assert.throws(()=>compile("orValue(d['missing'],defaults)",scope).eval(env),{code:'MAP_KEY_MISSING',path})
  assert.throws(()=>compile("d['none'][0]",scope),{code:'EXPR_TYPE'})
  assert.throws(()=>compile("orValue(d['none'],defaults)",{...scope,defaults:{...list,max:3}}),{code:'EXPR_TYPE'})
  for (const [type,v] of [['string',''],['bool',false],['int',0]]) {
    const p=compile('present(x)',{x:{optional:type}})
    assert.equal(p.eval({x:v}),true)
    assert.equal(p.eval({x:null}),false)
    assert.throws(()=>p.eval({x:undefined}),{code:'FRAME_TYPE'})
  }
  const guarded=compile('orValue(x, 1 / 0)',{x:{optional:'int'}})
  assert.equal(guarded.eval({x:0}),0)
  assert.throws(()=>guarded.eval({x:null}),{code:'DIV_ZERO',path})
  assert.throws(()=>compile('orValue(stock,unknown)'),{code:'EXPR_TYPE'})
  assert.throws(()=>compile('stock == stock'),{code:'EXPR_TYPE'})
})
