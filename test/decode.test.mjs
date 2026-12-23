import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeJSON } from 'gen-paint/decode'

function rejects(input, code, path = '') {
  assert.throws(() => decodeJSON(input), { name: 'DesignError', phase: 'decode', code, path })
}

test('decode accepts single JSON values and exact UTF-8 byte views', () => {
  const value = { text: '汉字🎨 " \\ \t \n \u0000', items: [null, false, true, 3, [], {}] }
  const json = JSON.stringify(value)
  const framed = new TextEncoder().encode('!' + json + '!')
  assert.deepEqual(decodeJSON(framed.subarray(1, -1)), value)
  assert.deepEqual(decodeJSON('\r\n\t ' + json + ' '), value)
  assert.equal(decodeJSON('"\\uD83C\\uDFA8"'), '🎨')
  assert.equal(decodeJSON('null'), null)
  assert.equal(decodeJSON('true'), true)
  rejects(new Uint16Array([48]), 'JSON_INPUT')
  rejects({}, 'JSON_INPUT')
})

test('decode compares decoded names per object, escaping the diagnostic pointer', () => {
  rejects('{"items":[{"a~/b":0,"\\u0061~\\/b":1}]}', 'JSON_DUPLICATE_KEY', '/items/0/a~0~1b')
  rejects('{"":1,"":2}', 'JSON_DUPLICATE_KEY', '/')
  rejects('{"🎨":0,"\\ud83c\\udfa8":1}', 'JSON_DUPLICATE_KEY', '/🎨')
  rejects('{"__proto__":1,"__proto__":2}', 'JSON_DUPLICATE_KEY', '/__proto__')
  assert.deepEqual(decodeJSON('{"a":{"a":1},"A":2,"é":3,"e\\u0301":4}'), { a: { a: 1 }, A: 2, é: 3, 'e\u0301': 4 })
})

test('decode preserves prototype-like field names as ordinary own data', () => {
  const result = decodeJSON('{"__proto__":{"ink":7},"constructor":2,"hasOwnProperty":3}')
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
  assert.equal(Object.hasOwn(result, '__proto__'), true)
  assert.equal(result.ink, undefined)
  assert.deepEqual(result.__proto__, { ink: 7 })
  assert.equal(result.constructor, 2)
  assert.equal(result.hasOwnProperty, 3)
})

test('decode rejects malformed UTF-8, unpaired surrogates and BOM consistently', () => {
  for (const invalid of [[0xc0, 0x80], [0xc3], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80]]) {
    rejects(Uint8Array.of(34, ...invalid, 34), 'JSON_UTF8')
  }
  rejects('"\ud800"', 'JSON_UNICODE')
  rejects('["\\ud800"]', 'JSON_UNICODE', '/0')
  rejects('{"a":{"\\udfff":1}}', 'JSON_UNICODE', '/a')
  rejects('{"a":"\\ud800x\\udfff"}', 'JSON_UNICODE', '/a')
  rejects('\ufeff0', 'JSON_SYNTAX')
  rejects(Uint8Array.of(0xef, 0xbb, 0xbf, 48), 'JSON_SYNTAX')
  assert.equal(decodeJSON('"\ufeff"'), '\ufeff')
})

test('decode shifts decimal digits exactly before checking safe integer range', () => {
  const json = '[0,-0.00e+9999,1.0,0.001e3,-12.300E+1,990e-1,90071992547409910e-1,-9007199254740991.0]'
  assert.deepEqual(decodeJSON(json), [0, 0, 1, 1, -123, 99, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER])
  for (const token of ['0.5', '1.00000000000000001', '1e-999', '1e999', '-9007199254740992',
    '9007199254740991.1', '9007199254740993', '90071992547409909e-1', '99e-' + '9'.repeat(100)]) {
    rejects('{"n":[' + token + ']}', 'JSON_INTEGER', '/n/0')
  }
})

test('decode rejects malformed tokens, extra values and non-JSON whitespace', () => {
  for (const text of ['', ' \r\n', '[', '{', '01', '+1', '1.', '1E+', '"x', '"x\n"', '"\\x20"', '"\\u12"',
    'NaN', '-Infinity', '/*x*/0', '[1,]', '{"x":false,}', '{"x" 1}', '[null true]', '\u00a0null']) {
    assert.throws(() => decodeJSON(text), { name: 'DesignError', phase: 'decode' })
  }
  rejects('{"a": [true, {"b":}]}', 'JSON_SYNTAX', '/a/1/b')
  rejects('[] {}', 'JSON_TRAILING')
  rejects('false\u0000', 'JSON_TRAILING')
})

test('decode enforces depth, numeric token and byte budgets before document validation', () => {
  const deep = '['.repeat(96) + '0' + ']'.repeat(96)
  assert.ok(Array.isArray(decodeJSON(deep)))
  rejects('[' + deep + ']', 'JSON_LIMIT', '/0'.repeat(96))
  assert.equal(decodeJSON('1.' + '0'.repeat(254)), 1)
  rejects('1.' + '0'.repeat(255), 'JSON_LIMIT')
  rejects(new Uint8Array(64 * 1024 * 1024 + 1), 'JSON_LIMIT')
  rejects('"'.concat('色'.repeat(22_369_622), '"'), 'JSON_LIMIT')
})

test('decode accepts 200,000 gradient rectangles and 512 pages in one compact document', () => {
  const fill = { kind: 'linear', x1: -10_000_000, x2: 10_000_000, from: '#112233', to: '#445566' }
  const op = { op: 'rect', x: -10_000_000, y: 0, width: 10_000_000, height: 10_000_000, fill }
  const element = JSON.stringify(op)
  const page = '{"width":10000000,"height":10000000,"ops":['
  const text = '{"version":"paint/0.1","pages":[' + page + (element + ',').repeat(199_999) +
    element + ']}' + (',' + page + ']}').repeat(511) + ']}'
  const { pages } = decodeJSON(text)
  assert.equal(pages.length, 512)
  assert.equal(pages[0].ops.length, 200_000)
  assert.deepEqual(pages[0].ops.at(-1), op)
})
