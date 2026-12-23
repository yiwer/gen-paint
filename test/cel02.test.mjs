import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileExpr, checkData, meter, sameType } from '../src/values.mjs'

const vectors = JSON.parse(readFileSync(new URL('../conformance/cel-vectors.json', import.meta.url)))
const { types, bindings, path, expression } = vectors
const compile = (source, env = types) => compileExpr(source, env, path, expression)
const evaluate = (source, frame = bindings) => compile(source).eval(frame)
const counted = remaining => ({ ...bindings, [meter]: { remaining, sizes: new WeakMap() } })

test('CEL exchange vectors pin result types, values, exact cost, error sites and profile isolation', () => {
  assert.equal(vectors.version, 'cel-vectors/0.2')
  assert.equal(expression, 'cel-core/0.2')
  checkData({record:types}, bindings)
  for (const c of vectors.cases) {
    const parse = () => compileExpr(c.source, types, path, c.expression ?? expression)
    if (c.error) {
      const [phase, code] = c.error
      assert.throws(() => parse().eval(bindings), { phase, code, path }, c.source)
      continue
    }
    const program = parse(), frame = counted(c.cost)
    assert.deepEqual(program.type, c.type, c.source)
    assert.deepEqual(program.eval(frame), c.value, c.source)
    assert.equal(frame[meter].remaining, 0, c.source)
    assert.throws(() => program.eval(counted(c.cost - 1)),
      { phase:'evaluate', code:'EXPR_BUDGET', path }, c.source)
  }
})

test('strict left-to-right guards protect map lookups, list access and denominator evaluation', () => {
  const source = "size(refs) > 0 && refs[0] in labels ? labels[refs[0]] : '—'"
  const p = compile(source)
  assert.equal(p.eval(bindings), '黎明')
  assert.equal(p.eval({ ...bindings, refs:[] }), '—')
  assert.equal(p.eval({ ...bindings, labels:{} }), '—')
  assert.equal(evaluate("!rows[0].active || rows[0].count > 0 ? string(rows[1].count % 3) : 'x'"), '2')
  assert.equal(evaluate("true || false && false ? 'a' : 'b'"), 'a')
  assert.equal(evaluate("false || false ? 'a' : true && true ? 'b' : 'c'"), 'b')
  assert.throws(() => evaluate("rows[2].count % (1 / 0)"), { code:'LIST_INDEX', path })
  assert.throws(() => evaluate("1 % 0 > rows[2].count"), { code:'DIV_ZERO', path })
  assert.throws(() => evaluate("true || missing"), { code:'EXPR_TYPE', path })
})

test('remainder and ordered comparisons preserve exact integers through both safe limits', () => {
  const t = { a:'int', b:'int' }
  const remainder = compile('a % b', t)
  const eq = compile('a / b * b + a % b == a', t)
  const comparisons = ['<','<=','>','>='].map(op => compile('a ' + op + ' b', t))
  const n = Number.MAX_SAFE_INTEGER
  const values = [-n, -n+1, -123, -3, -1, 0, 1, 2, 101, n-1, n]
  for (const a of values) for (const b of values) {
    const frame = {a,b}
    assert.deepEqual(comparisons.map(p=>p.eval(frame)), [a<b, a<=b, a>b, a>=b])
    if (!b) assert.throws(()=>remainder.eval(frame), {code:'DIV_ZERO', path})
    else {
      const r = remainder.eval(frame)
      assert.ok(Math.abs(r) < Math.abs(b) && (!r || Math.sign(r) === Math.sign(a)))
      assert.equal(eq.eval(frame), true)
    }
  }
  assert.throws(() => evaluate('9007199254740991 + 1 > 0'), { code:'INT_RANGE', path })
  assert.equal(compile('string(a)', t).eval({a:-0}), '0')
})

test('subscripts keep nominal domains, shape bounds and inert data-property reads', () => {
  const a = { id:'Item' }, b = { id:'Page' }
  assert.equal(sameType(a, types.refs.list), true)
  assert.equal(sameType(a, b), false)
  assert.equal(sameType(types.rows, { ...types.rows, max:6 }), false)
  for (const src of ['refs[0] == page', 'labels[page]', 'page in labels', 'refs[0] < page',
    'size(refs[0])', "refs[0] == '甲一'", "refs[0] + ''", "true ? refs[0] : page"]) {
    assert.throws(() => compile(src, { ...types, page:b }), { code:'EXPR_TYPE', path }, src)
  }
  const arr = []
  Object.defineProperty(arr, '0', { get() { throw Error('unexpected getter') } })
  assert.throws(() => evaluate('refs[0]', { ...bindings, refs:arr }), { code:'FRAME_MISSING', path })
  assert.throws(() => evaluate('refs[0]', { ...bindings, refs:[7] }), { code:'FRAME_TYPE', path })
  assert.equal(evaluate('rows[1 - 1].active'), true)
  const list = { list:types.refs, max:2 }
  assert.equal(compile('r[0][1]', {r:list}).eval({r:[bindings.refs]}), '乙')
})

test('token and tree limits apply before any short circuit, with legacy punctuation preserved', () => {
  assert.equal(evaluate('!'.repeat(63)+'true'), false)
  assert.equal(evaluate('false || '.repeat(63)+'true'), true)
  for (const source of ['!'.repeat(64)+'true', 'true || '.repeat(64)+'true', "'蓝'" + ' '.repeat(4092)]) {
    assert.throws(() => compile(source), { code:'EXPR_LIMIT', path })
  }
  for (const source of ['true &&', '1 >=', '1 ==! = 2', '1 <> 2', '1 %', '!!', 'rows[]',
    'string()', 'string(1, 2)', 'x => true', '!!true = true']) {
    assert.throws(() => compile(source), { code:'EXPR_SYNTAX', path }, source)
  }
  assert.throws(() => compileExpr('true', {}, path, 'cel-core/0.9'), {code:'UNSUPPORTED_VERSION', path})
  assert.throws(() => compileExpr('false || true', {}, path), {code:'EXPR_SYNTAX', path})
  for (const v of ['cel-core/0.1','cel-core/0.2']) {
    const p = compileExpr("string != 0 ? '!% && || < >' : ''", types, path, v)
    assert.equal(p.eval(bindings), '!% && || < >')
    assert.equal(compileExpr('7 * -2 + 3', {}, path, v).eval({}), -11)
  }
})
