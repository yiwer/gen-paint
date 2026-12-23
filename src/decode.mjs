import { fail } from './error.mjs'

const MAX_BYTES = 64 * 1024 * 1024
const MAX_DEPTH = 96
const MAX_VALUES = 2_500_000
const MAX_NUMBER = 256

function sourceText(input) {
  if (typeof input === 'string') {
    if (input.length > MAX_BYTES) fail('decode', 'JSON_LIMIT', '')
    if (!input.isWellFormed()) fail('decode', 'JSON_UNICODE', '')
    // Only large strings need an exact byte count. Never allocate a second 64 MiB buffer.
    if (input.length * 3 > MAX_BYTES) {
      let bytes = 0
      for (let i = 0; i < input.length; i++) {
        const cp = input.codePointAt(i)
        bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4
        if (cp > 0xffff) i++
        if (bytes > MAX_BYTES) fail('decode', 'JSON_LIMIT', '')
      }
    }
    return input
  }
  if (!(input instanceof Uint8Array)) fail('decode', 'JSON_INPUT', '')
  if (input.byteLength > MAX_BYTES) fail('decode', 'JSON_LIMIT', '')
  try {
    // Preserve a BOM so the same JSON grammar applies to text and bytes.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input)
  } catch {
    fail('decode', 'JSON_UTF8', '')
  }
}

// Shift the decimal point on digits before any floating-point conversion of the value.
function exactInteger(match, reject) {
  const [token, whole, fraction = '', exponent = '0'] = match
  if (token.length > MAX_NUMBER) reject('JSON_LIMIT')
  const digits = (whole + fraction).replace(/^0+/, '')
  if (!digits) return 0
  const end = digits.length - fraction.length + Number(exponent)
  if (end < 1 || end > 16 || /[1-9]/.test(digits.slice(end))) reject('JSON_INTEGER')
  const magnitude = Number(digits.slice(0, end).padEnd(end, '0'))
  if (!Number.isSafeInteger(magnitude)) reject('JSON_INTEGER')
  return token[0] === '-' ? -magnitude : magnitude
}

/** Decode a single JSON value with unique object keys and exact safe integers. */
export function decodeJSON(input) {
  const source = sourceText(input)
  const number = /-?(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?/y
  const path = []
  let i = 0
  let remaining = MAX_VALUES

  function reject(code = 'JSON_SYNTAX') {
    const pointer = path.map(k => '/' + String(k).replaceAll('~', '~0').replaceAll('/', '~1')).join('')
    fail('decode', code, pointer)
  }

  function skip() {
    while (source[i] === ' ' || source[i] === '\r' || source[i] === '\n' || source[i] === '\t') i++
  }

  function quoted() {
    if (source[i] !== '"') reject()
    const start = i++
    while (i < source.length) {
      const c = source[i++]
      if (c === '\\') i++
      else if (c === '"') {
        // Only a single string token reaches JSON.parse. It never sees objects or numbers.
        let value
        try { value = JSON.parse(source.slice(start, i)) } catch { reject() }
        if (!value.isWellFormed()) reject('JSON_UNICODE')
        return value
      }
    }
    reject()
  }

  function container(isArray) {
    if (path.length >= MAX_DEPTH) reject('JSON_LIMIT')
    const result = isArray ? [] : {}
    const close = isArray ? ']' : '}'
    i++
    skip()
    if (source[i] !== close) {
      while (true) {
        const key = isArray ? result.length : quoted()
        path.push(key)
        if (!isArray) {
          if (Object.hasOwn(result, key)) reject('JSON_DUPLICATE_KEY')
          skip()
          if (source[i++] !== ':') reject()
        }
        const item = value()
        if (isArray) result.push(item)
        else Object.defineProperty(result, key, { value: item, enumerable: true, writable: true, configurable: true })
        path.pop()
        skip()
        if (source[i] === close) break
        if (source[i++] !== ',') reject()
        skip()
      }
    }
    i++
    return result
  }

  function value() {
    if (--remaining < 0) reject('JSON_LIMIT')
    skip()
    switch (source[i]) {
      case '[': return container(true)
      case '{': return container(false)
      case '"': return quoted()
      case 'n': if (source.startsWith('null', i)) { i += 4; return null } break
      case 't': if (source.startsWith('true', i)) { i += 4; return true } break
      case 'f': if (source.startsWith('false', i)) { i += 5; return false } break
      default: {
        number.lastIndex = i
        const match = number.exec(source)
        if (!match) reject()
        i = number.lastIndex
        return exactInteger(match, reject)
      }
    }
    reject()
  }

  const result = value()
  skip()
  if (i !== source.length) reject('JSON_TRAILING')
  return result
}
