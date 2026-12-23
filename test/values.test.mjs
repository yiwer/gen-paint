import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkType, checkData, compileExpr, meter } from '../src/values.mjs'

const product = { id: 'Product' }
const catalog = { record: {
  labels: { map: 'string', key: product, max: 3 },
  offers: { list: product, max: 4 },
} }

test('a published type is closed at every level, including a map key', () => {
  checkType(catalog, '/input')
  checkType({ record: {} }, '/input')
  for (const type of [
    'float', null, [], {}, { id: '' }, { id: 'A', extra: 0 }, { record: null },
    { record: { 'bad.name': 'int' } }, { record: {}, extra: 'int' },
    { list: 'int' }, { list: 'int', max: -1 }, { list: 'int', max: 2, key: 'string' },
    { map: 'int', key: 'bool', max: 2 }, { map: 'int', key: 'string', max: 2, extra: 0 },
    { map: 'int', key: { id: 'A', extra: 0 }, max: 2 },
  ]) {
    assert.throws(() => checkType(type, '/input'), { phase: 'compile', code: 'TYPE_INVALID' })
  }
})

const types = { root: catalog, item: product }
const env = { root: { labels: { M: '蓝' }, offers: ['M', 'N'] }, item: 'M' }
const compile = source => compileExpr(source, types, '/fill/cel')
const read = (source, frame = env) => compile(source).eval(frame)

const measured = remaining => ({ remaining, sizes: new WeakMap() })
const overBudget = { phase: 'evaluate', code: 'EXPR_BUDGET', path: '/fill/cel' }

test('repeat frames share map sizing work, but a different map or compose must pay again', () => {
  const base = { ...env, [meter]: measured(7) }
  const size = compile('size(root.labels)')
  assert.equal(size.eval({ ...base }), 1) // call, selection, root and one entry
  assert.equal(compile('size(root.labels)').eval({ ...base, item: 'N' }), 1)
  assert.equal(base[meter].remaining, 0)
  assert.throws(() => size.eval(base), overBudget)
  const cold = { ...env, [meter]: measured(3) }
  assert.throws(() => size.eval(cold), overBudget)
  const distinct = { ...env, [meter]: measured(7) }
  size.eval(distinct)
  assert.throws(() => size.eval({ ...distinct, root: structuredClone(env.root) }), overBudget)
})

test('expression cost covers every executed node and UTF-16 work, even on unequal strings', () => {
  for (const [source, expected, units] of [
    ['(true ? 1 : 1 / 0)', 1, 4],
    ["size('😀')", 1, 4],
    ["'a' != '😀'", true, 6],
    ["'ab' + '😀'", 'ab😀', 7],
    ['item == item', true, 5],
    ['item in root.labels', true, 5],
    ['root.labels[item]', '蓝', 5],
    ['size(root.offers)', 2, 3],
  ]) {
    const p = compile(source)
    const frame = { ...env, [meter]: measured(units) }
    assert.equal(p.eval(frame), expected)
    assert.equal(frame[meter].remaining, 0, source)
    assert.throws(() => p.eval({ ...env, [meter]: measured(units - 1) }), overBudget)
  }
  const long = { ...env, item: 'a'.repeat(100_000), [meter]: measured(100_000) }
  assert.throws(() => read('root.labels[item]', long), overBudget)
})

test('malformed host frames fail at the expression path, without touching a getter', () => {
  for (const frame of [{ n: '1' }, { n: null }, { n: 1.5 }]) {
    const p = compileExpr('n + 1', { n: 'int' }, '/total')
    assert.throws(() => p.eval(frame), { phase: 'evaluate', code: 'FRAME_TYPE', path: '/total' })
  }
  assert.throws(() => read('size(root.labels)', { root: { labels: null } }),
    { phase: 'evaluate', code: 'FRAME_TYPE' })
  for (const cost of [null, measured(NaN), {}, Object.freeze(measured(10)),
    { get remaining() { throw Error('unexpected read') }, sizes: new WeakMap() }]) {
    assert.throws(() => read('1', { [meter]: cost }), overBudget)
  }
})

test('a shallow freeze cannot hide a change to the nested declaration', () => {
  const locked = Object.freeze({ list: 'int', max: 10 })
  const fields = { n: locked }
  const root = Object.freeze({ record: fields })
  checkType(root)
  fields.n = { list: 'int', max: -1 }
  assert.throws(() => compileExpr('size(root.n)', { root }), { phase: 'compile', code: 'TYPE_INVALID' })
  let nested = locked
  for (let i = 0; i < 63; i++) nested = Object.freeze({ list: nested, max: 1 })
  assert.throws(() => checkType(nested), { phase: 'compile', code: 'TYPE_INVALID' })
})

test('a map lookup requires its declared nominal domain and never reads inherited properties', () => {
  assert.deepEqual(compile('root.offers').type, { list: product, max: 4 })
  assert.equal(compile('root.labels[item]').type, 'string')
  assert.equal(read('root.labels[item]'), '蓝')
  assert.equal(read('item in root.labels'), true)
  assert.equal(read('item in root.labels', { ...env, item: 'constructor' }), false)
  assert.throws(() => read('root.labels[item]', { ...env, item: '__proto__' }),
    { phase: 'evaluate', code: 'MAP_KEY_MISSING', path: '/fill/cel' })
  assert.equal(read('root.labels[item]', {
    root: { ...env.root, labels: { ['__proto__']: 'ok' } }, item: '__proto__',
  }), 'ok')
  for (const source of ['root.labels[item]', 'item in root.labels']) {
    assert.throws(() => compileExpr(source, { ...types, item: { id: 'Order' } }),
      { phase: 'compile', code: 'EXPR_TYPE' })
  }
  for (const source of ["root.labels['M']", 'root.labels.a', 'root[item]', 'root.toString', 'constructor']) {
    assert.throws(() => compile(source), { phase: 'compile', code: 'EXPR_TYPE' })
  }
})

test('both conditional branches must type-check, only the selected branch is evaluated', () => {
  const label = compile("item in root.labels ? '蓝' + root.labels[item] : '缺货'")
  assert.equal(label.eval(env), '蓝蓝')
  assert.equal(label.eval({ ...env, item: 'N' }), '缺货')
  assert.equal(read("true ? false ? 'a' : 'b' : 'c'"), 'b')
  assert.equal(read("false ? 'a' : false ? 'b' : 'c'"), 'c')
  assert.equal(read("item == item ? true : false"), true)
  assert.equal(read("size(root.offers) != size(root.labels)"), true)
  assert.equal(read("size('🖼️')"), 2)
  assert.equal(read("'A\\tB\\'\\\\C\\r\\n'"), "A\tB'\\C\r\n")
  assert.equal(read("(true ? root : root).labels[item]"), '蓝')
  for (const source of ["item == 'M'", 'size(root)', "true ? 'a' : root.missing",
    "false ? item : 'M'", "item ? true : false", 'root == root', "'a' + item"]) {
    assert.throws(() => compile(source), { phase: 'compile', code: 'EXPR_TYPE' })
  }
})

test('the same checked translation rule handles fallback, new keys and missing fallback', () => {
  const names = { map: 'string', key: 'string', max: 3 }
  const root = { record: { names } }
  const program = compileExpr("lang in root.names ? root.names[lang] : root.names['zh']",
    { root, lang: 'string' }, '/text/cel')
  const translate = labels => {
    const data = { names: Object.assign(Object.create(null), labels) }
    checkData(root, data)
    return program.eval({ root: data, lang: 'en' })
  }
  assert.equal(translate({ zh: '手册' }), '手册')
  assert.equal(translate({ zh: '手册', en: 'Manual' }), 'Manual')
  assert.equal(translate({ en: '' }), '')
  assert.throws(() => translate({}), { phase: 'evaluate', code: 'MAP_KEY_MISSING', path: '/text/cel' })
  assert.throws(() => program.eval({}), { phase: 'evaluate', code: 'FRAME_MISSING', path: '/text/cel' })
})

test('integer arithmetic uses safe intermediates and division toward zero', () => {
  assert.equal(read('2 + 3 * (10 - 2) / 5'), 6)
  assert.equal(read('20 / 3 / 2'), 3)
  assert.equal(read('-7 / 3'), -2)
  assert.equal(read('1 / -2'), 0)
  assert.equal(read('-0'), 0)
  assert.equal(read('true ? 10 : 1 / 0'), 10)
  assert.throws(() => read('1 / 0'), { phase: 'evaluate', code: 'DIV_ZERO' })
  assert.throws(() => compile('9007199254740992'), { phase: 'compile', code: 'INT_RANGE' })
  assert.throws(() => read('9007199254740991 + 1 - 1'), { phase: 'evaluate', code: 'INT_RANGE' })
  for (const source of ["'9' + 1", "1 * '2'", 'true / 2', '2 == false']) {
    assert.throws(() => compile(source), { phase: 'compile', code: 'EXPR_TYPE' })
  }
})

test('input syntax is closed and the limits also cover flat infix chains and UTF-8', () => {
  for (const source of ['', '1;2', '1e2', '"x"', "'\\u1234'", "'\ud800'", "'' ''",
    'random()', 'size()', '01', 'true && false', 'root.labels[', 'item()', '1 +', '1 / 2)']) {
    assert.throws(() => compile(source), { phase: 'compile', code: 'EXPR_SYNTAX', path: '/fill/cel' })
  }
  const grouped = n => '('.repeat(n) + '1' + ')'.repeat(n)
  assert.equal(read(grouped(63)), 1)
  assert.equal(read('1+'.repeat(63) + '1'), 64)
  assert.equal(read("'蓝'" + ' '.repeat(4091)), '蓝')
  for (const source of [grouped(64), '1+'.repeat(64) + '1', "'蓝'" + ' '.repeat(4092)]) {
    assert.throws(() => compile(source), { phase: 'compile', code: 'EXPR_LIMIT' })
  }
  assert.throws(() => compileExpr('x + x', { x: 'string' }).eval({ x: 'a'.repeat(2_000_001) }),
    { phase: 'evaluate', code: 'STRING_LIMIT' })
})

test('conditional composite types match structurally, including domains and cardinality bounds', () => {
  const left = { record: { a: product, b: catalog } }
  const right = { record: { b: structuredClone(catalog), a: structuredClone(product) } }
  const choose = right => compileExpr('true ? l : r', { l: left, r: right })
  assert.deepEqual(choose(right).type, left)
  right.record.b.record.offers.max++
  assert.throws(() => choose(right), { phase: 'compile', code: 'EXPR_TYPE' })
  assert.throws(() => choose('int'), { phase: 'compile', code: 'EXPR_TYPE' })
})

test('validation distinguishes required fields, unexpected keys and invalid values by JSON Pointer', () => {
  checkData(catalog, { labels: { M: '蓝' }, offers: ['M', 'M'] }, '/data')
  for (const [value, code, path] of [
    [{ labels: {} }, 'DATA_MISSING', '/offers'],
    [{ labels: {}, offers: [], x: 0 }, 'DATA_EXTRA', '/x'],
    [{ labels: { 'A/~': false }, offers: [] }, 'DATA_TYPE', '/labels/A~1~0'],
    [{ labels: { '': 'unnamed' }, offers: [] }, 'DATA_TYPE', '/labels/'],
    [{ labels: {}, offers: ['M', ''] }, 'DATA_TYPE', '/offers/1'],
    [{ labels: {}, offers: Array(5).fill('M') }, 'DATA_LIMIT', '/offers'],
    [{ labels: { a: '', b: '', c: '', d: '' }, offers: [] }, 'DATA_LIMIT', '/labels'],
  ]) {
    assert.throws(() => checkData(catalog, value, '/data'), { phase: 'data', code, path: '/data' + path })
  }
  for (const [type, bad] of [
    ['int', 1.3], ['int', Number.MAX_SAFE_INTEGER + 1], ['int', null],
    ['bool', 0], ['string', '\ud800'], [{ list: 'int', max: 1 }, Array(1)],
    [{ record: { a: 'string' } }, { get a() { throw Error('unexpected read') } }],
  ]) {
    assert.throws(() => checkData(type, bad), { phase: 'data', code: 'DATA_TYPE' })
  }
})
