import { fail } from './error.mjs'
import { coefficient, compareValues, fromCoefficient, validDate, validDecimal } from './scalars.mjs'

// Host-only attachment. Object spread carries it to nested lexical frames.
export const meter = Symbol('expression budget')

const own = Object.hasOwn
const pointer = (path, key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')
const identifier = name => typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
const scalar = type => type === 'int' || type === 'string' || type === 'bool'

// Inputs are JSON values. Accept null-prototype dictionaries, never accessor properties.
function dictionary(value) {
  if (value === null || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return (proto === null || proto === Object.prototype) && Reflect.ownKeys(value).every(key => {
    const desc = Object.getOwnPropertyDescriptor(value, key)
    return typeof key === 'string' && desc.enumerable && own(desc, 'value')
  })
}

// A cached declaration can be reused as a root. Nested occurrences still count
// toward their enclosing type's height and total node budget.
const checkedTypes = new Map([['types/0.1',new WeakSet()], ['types/0.2',new WeakSet()]])
export function checkType(type, path = '', version = 'types/0.1') {
  const checked = checkedTypes.get(version)
  if (!checked) fail('compile','UNSUPPORTED_VERSION',path)
  if (checked.has(type)) return
  const typed = version==='types/0.2'
  let count = 0
  function visit(t, at, depth) {
    const invalid = (where = at) => fail('compile', 'TYPE_INVALID', where)
    if (depth > 64 || ++count > 4096) invalid()
    if (scalar(t) || (typed && t==='date')) return true
    if (!dictionary(t)) invalid()
    let immutable = Object.isFrozen(t)
    const fields = Object.keys(t).length
    if (typed && own(t, 'decimal')) {
      if (fields !== 2 || !own(t, 'unit')) invalid()
      if (!Number.isInteger(t.decimal) || t.decimal<0 || t.decimal>9) invalid(at+'/decimal')
      if (!identifier(t.unit)) invalid(at+'/unit')
    } else if (typed && own(t, 'optional')) {
      if (fields !== 1) invalid()
      if (!visit(t.optional, at+'/optional', depth+1)) immutable = false
      if (own(t.optional, 'optional')) invalid(at+'/optional')
    } else if (own(t, 'id')) {
      if (fields !== 1 || !identifier(t.id)) invalid()
    } else if (own(t, 'record')) {
      if (fields !== 1 || !dictionary(t.record)) invalid()
      if (!Object.isFrozen(t.record)) immutable = false
      for (const key of Object.keys(t.record).sort()) {
        const field = pointer(at + '/record', key)
        if (!identifier(key)) invalid(field)
        if (!visit(t.record[key], field, depth + 1)) immutable = false
      }
    } else {
      if (!own(t, 'max') || !Number.isSafeInteger(t.max) || t.max < 0) invalid()
      if (own(t, 'list') && fields === 2) {
        if (!visit(t.list, at + '/list', depth + 1)) immutable = false
      } else if (own(t, 'map') && own(t, 'key') && fields === 3) {
        if (!visit(t.key, at + '/key', depth + 1)) immutable = false
        if (t.key !== 'string' && !own(t.key, 'id')) invalid(at + '/key')
        if (!visit(t.map, at + '/map', depth + 1)) immutable = false
      } else invalid()
    }
    if (immutable) checked.add(t)
    return immutable
  }
  visit(type, path, 1)
}

const text = value => typeof value === 'string' && !/[\ud800-\udfff]/u.test(value)

export function checkData(type, value, path = '', version = 'types/0.1') {
  checkType(type, path, version)
  function visit(t, v, at) {
    const invalid = () => fail('data', 'DATA_TYPE', at)
    if (t === 'int') {
      if (!Number.isSafeInteger(v)) invalid()
    } else if (t === 'bool') {
      if (typeof v !== 'boolean') invalid()
    } else if (t === 'date') {
      if (!validDate(v)) invalid()
    } else if (own(t, 'decimal')) {
      if (!validDecimal(t,v)) invalid()
    } else if (own(t, 'optional')) {
      if (v!==null) visit(t.optional,v,at)
    } else if (t === 'string' || own(t, 'id')) {
      if (!text(v) || (t !== 'string' && v.length === 0)) invalid()
    } else if (own(t, 'list')) {
      if (!Array.isArray(v)) invalid()
      if (v.length > t.max) fail('data', 'DATA_LIMIT', at)
      if (Reflect.ownKeys(v).length !== v.length + 1) invalid()
      for (let i = 0; i < v.length; ++i) {
        const item = Object.getOwnPropertyDescriptor(v, i)
        if (!item?.enumerable || !own(item, 'value')) invalid()
        visit(t.list, item.value, at + '/' + i)
      }
    } else {
      if (!dictionary(v)) invalid()
      const keys = Object.keys(v).sort()
      if (own(t, 'map')) {
        if (keys.length > t.max) fail('data', 'DATA_LIMIT', at)
        for (const key of keys) {
          const entry = pointer(at, key)
          visit(t.key, key, entry)
          visit(t.map, v[key], entry)
        }
      } else {
        for (const key of keys) {
          if (!own(t.record, key)) fail('data', 'DATA_EXTRA', pointer(at, key))
        }
        for (const key of Object.keys(t.record).sort()) {
          const field = pointer(at, key)
          if (!own(v, key)) fail('data', 'DATA_MISSING', field)
          visit(t.record[key], v[key], field)
        }
      }
    }
  }
  visit(type, value, path)
}

export function sameType(a, b) {
  if (a === b) return true
  if (scalar(a) || scalar(b) || a==='date' || b==='date') return false
  if (own(a, 'decimal')) return own(b, 'decimal') && a.decimal===b.decimal && a.unit===b.unit
  if (own(a, 'optional')) return own(b, 'optional') && sameType(a.optional,b.optional)
  if (own(a, 'id')) return own(b, 'id') && a.id === b.id
  if (own(a, 'list')) return own(b, 'list') && a.max === b.max && sameType(a.list, b.list)
  if (own(a, 'map')) {
    return own(b, 'map') && a.max === b.max && sameType(a.key, b.key) && sameType(a.map, b.map)
  }
  const names = Object.keys(a.record)
  return own(b, 'record') && names.length === Object.keys(b.record).length &&
    names.every(k => own(b.record, k) && sameType(a.record[k], b.record[k]))
}

function tokens(source, path, extended, typed) {
  if (typeof source !== 'string') fail('compile', 'EXPR_SYNTAX', path)
  if (source.length > 4096 || new TextEncoder().encode(source).length > 4096) {
    fail('compile', 'EXPR_LIMIT', path)
  }
  if (!text(source)) fail('compile', 'EXPR_SYNTAX', path)
  // Group 1 marks operators introduced by cel-core/0.2. Reject them during
  // lexing in older profiles, before name resolution or type checking.
  const pattern = /[ \t\r\n]+|[A-Za-z_][A-Za-z0-9_]*|0|[1-9][0-9]*|'(?:[^'\\\x00-\x1f]|\\['\\nrt])*'|==|!=|[.\[\]()+*/?:-]|(&&|\|\||<=|>=|[!<>%])|(,)/uy
  const result = []
  while (pattern.lastIndex < source.length) {
    const match = pattern.exec(source)
    if (!match || (!extended && match[1]) || (!typed && match[2])) fail('compile', 'EXPR_SYNTAX', path)
    if (match[0].trim()) result.push(match[0])
  }
  return result
}

const precedence = new Map([
  ['||', 1], ['&&', 2],
  ['in', 3], ['==', 3], ['!=', 3], ['<', 3], ['<=', 3], ['>', 3], ['>=', 3],
  ['+', 4], ['-', 4], ['*', 5], ['/', 5], ['%', 5],
])
const reserved = new Set(['in', 'true', 'false', 'null'])

// Compile to typed closures over an already validated frame. No host identifiers or calls.
export function compileExpr(source, envTypes, path = '', version = 'cel-core/0.1') {
  const typed = version === 'cel-core/0.3'
  const extended = typed || version === 'cel-core/0.2'
  if (!extended && version !== 'cel-core/0.1') fail('compile', 'UNSUPPORTED_VERSION', path)
  const input = tokens(source, path, extended, typed)
  if (!dictionary(envTypes)) fail('compile', 'TYPE_INVALID', path)
  for (const name of Object.keys(envTypes)) {
    if (!identifier(name) || reserved.has(name)) fail('compile', 'TYPE_INVALID', path)
    checkType(envTypes[name], path, typed ? 'types/0.2' : 'types/0.1')
  }
  let pos = 0
  const peek = () => input[pos]
  const next = () => input[pos++]
  const syntax = () => fail('compile', 'EXPR_SYNTAX', path)
  const requireType = ok => { if (!ok) fail('compile', 'EXPR_TYPE', path) }
  const expect = token => { if (next() !== token) syntax() }
  const limit = () => fail('compile', 'EXPR_LIMIT', path)
  function charge({ cost }, units) {
    if (cost.remaining < units) fail('evaluate', 'EXPR_BUDGET', path)
    cost.remaining -= units
  }
  const read = (obj, key, type, code = 'FRAME_MISSING') => {
    const prop = obj != null && Object.getOwnPropertyDescriptor(obj, key)
    if (!prop || !own(prop, 'value')) fail('evaluate', code, path)
    // Constant-time guard only. The caller already validated the entire value tree.
    const v = prop.value
    if (own(type,'optional')) {
      if (v===null) return null
      type = type.optional
    }
    const ok = type === 'int' ? Number.isSafeInteger(v) :
      type === 'date' ? validDate(v) :
      own(type,'decimal') ? validDecimal(type,v) :
      type === 'bool' ? typeof v === 'boolean' :
      type === 'string' || own(type, 'id') ? typeof v === 'string' && (v.length || type === 'string') :
      own(type, 'list') ? Array.isArray(v) :
      v !== null && typeof v === 'object' && !Array.isArray(v)
    if (!ok) fail('evaluate', 'FRAME_TYPE', path)
    return v
  }
  function node(type, evaluate, ...children) {
    const height = 1 + Math.max(0, ...children.map(c => c.height))
    if (height > 64) limit()
    return { type, height, eval(scope) {
      charge(scope, 1)
      return evaluate(scope)
    } }
  }
  function primary(depth) {
    const token = next()
    if (/^[0-9]/.test(token)) {
      const value = Number(token)
      if (!Number.isSafeInteger(value)) fail('compile', 'INT_RANGE', path)
      return node('int', () => value)
    }
    if (token === '-' || token === '!') {
      const arg = expression(depth + 1, 6)
      if (token === '!') {
        requireType(arg.type === 'bool')
        return node('bool', env => !arg.eval(env), arg)
      }
      if (own(arg.type,'decimal')) {
        return node(arg.type, env => fromCoefficient(arg.type,-coefficient(arg.eval(env)),path),arg)
      }
      requireType(arg.type === 'int')
      return node('int', env => 0 - arg.eval(env), arg)
    }
    if (token === '(') {
      const inner = expression(depth + 1)
      expect(')')
      return node(inner.type, inner.eval, inner)
    }
    if (token === 'true' || token === 'false') return node('bool', () => token === 'true')
    if (token?.startsWith("'")) {
      const escapes = { n: '\n', r: '\r', t: '\t', "'": "'", '\\': '\\' }
      const value = token.slice(1, -1).replace(/\\(.)/gu, (_, key) => escapes[key])
      return node('string', () => value)
    }
    if (!identifier(token) || reserved.has(token)) syntax()
    if (peek() === '(') {
      const optionalCall = typed && (token==='present' || token==='orValue')
      if (token !== 'size' && !(extended && token === 'string') && !optionalCall) syntax()
      next()
      const arg = expression(depth + 1)
      if (token==='orValue') {
        expect(',')
        const fallback = expression(depth + 1)
        expect(')')
        requireType(own(arg.type,'optional') && sameType(arg.type.optional,fallback.type))
        return node(fallback.type, env => arg.eval(env) ?? fallback.eval(env), arg, fallback)
      }
      expect(')')
      if (token==='present') {
        requireType(own(arg.type,'optional'))
        return node('bool', env => arg.eval(env)!==null, arg)
      }
      if (token === 'string') {
        requireType(arg.type === 'int' || arg.type === 'bool' || arg.type==='date' || own(arg.type,'decimal'))
        return node('string', env => {
          const result = String(arg.eval(env))
          charge(env, result.length)
          return result
        }, arg)
      }
      requireType(arg.type === 'string' || own(arg.type, 'list') || own(arg.type, 'map'))
      return node('int', env => {
        const value = arg.eval(env)
        if (typeof value === 'string') {
          charge(env, value.length)
          let n = 0
          for (const _ of value) ++n
          return n
        }
        if (Array.isArray(value)) return value.length
        const sizes = env.cost.sizes
        if (sizes.has(value)) return sizes.get(value)
        const n = Object.keys(value).length
        charge(env, n)
        sizes.set(value, n)
        return n
      }, arg)
    }
    requireType(own(envTypes, token))
    const type = envTypes[token]
    return node(type, env => read(env.frame, token, type))
  }
  function select(base, depth) {
    if (next() === '.') {
      const name = next()
      if (!identifier(name)) syntax()
      requireType(own(base.type, 'record') && own(base.type.record, name))
      const type = base.type.record[name]
      return node(type, env => read(base.eval(env), name, type), base)
    }
    const key = expression(depth + 1)
    expect(']')
    if (extended && own(base.type, 'list')) {
      requireType(key.type === 'int')
      return node(base.type.list, env => {
        const list = base.eval(env), index = key.eval(env)
        if (index < 0 || index >= list.length) fail('evaluate', 'LIST_INDEX', path)
        return read(list, index, base.type.list)
      }, base, key)
    }
    requireType(own(base.type, 'map') && sameType(base.type.key, key.type))
    return node(base.type.map, env => {
      const map = base.eval(env), name = key.eval(env)
      charge(env, name.length)
      return read(map, name, base.type.map, 'MAP_KEY_MISSING')
    }, base, key)
  }
  function binary(op, left, right) {
    if (op === '&&' || op === '||') {
      requireType(left.type === 'bool' && right.type === 'bool')
      // The profile fixes both evaluation order and cost, even when the
      // left operand fails and the right operand could decide the result.
      return node('bool', op === '&&'
        ? env => left.eval(env) && right.eval(env)
        : env => left.eval(env) || right.eval(env), left, right)
    }
    if (op === 'in') {
      requireType(own(right.type, 'map') && sameType(left.type, right.type.key))
      return node('bool', env => {
        const key = left.eval(env), map = right.eval(env)
        charge(env, key.length)
        return own(map, key)
      }, left, right)
    }
    if (op === '==' || op === '!=') {
      requireType((scalar(left.type) || left.type==='date' || own(left.type,'decimal') || own(left.type, 'id')) &&
        sameType(left.type, right.type))
      return node('bool', env => {
        const a = left.eval(env), b = right.eval(env)
        if (left.type==='string' || own(left.type,'id')) charge(env, a.length + b.length)
        return (a === b) === (op === '==')
      }, left, right)
    }
    if (op === '+' && left.type === 'string' && right.type === 'string') {
      return node('string', env => {
        const a = left.eval(env), b = right.eval(env)
        charge(env, a.length + b.length)
        if (a.length + b.length > 4000000) fail('evaluate', 'STRING_LIMIT', path)
        return a + b
      }, left, right)
    }
    const ld = own(left.type,'decimal'), rd = own(right.type,'decimal')
    if (op === '<' || op === '<=' || op === '>' || op === '>=') {
      requireType((left.type==='int' || left.type==='date' || ld) && sameType(left.type,right.type))
      return node('bool', env => {
        const cmp = compareValues(left.type,left.eval(env),right.eval(env))
        return op === '<' ? cmp<0 : op === '<=' ? cmp<=0 : op === '>' ? cmp>0 : cmp>=0
      }, left, right)
    }
    if (ld || rd) {
      if (op==='*') requireType((ld && right.type==='int') || (rd && left.type==='int'))
      else requireType((op==='+' || op==='-') && sameType(left.type,right.type))
      const type = ld ? left.type : right.type
      return node(type, env => {
        const a = coefficient(left.eval(env)), b = coefficient(right.eval(env))
        return fromCoefficient(type, op==='+' ? a+b : op==='-' ? a-b : a*b, path)
      }, left, right)
    }
    requireType(left.type === 'int' && right.type === 'int')
    return node('int', env => {
      const a = BigInt(left.eval(env)), b = BigInt(right.eval(env))
      if ((op === '/' || op === '%') && b === 0n) fail('evaluate', 'DIV_ZERO', path)
      const n = Number(op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '%' ? a % b : a / b)
      if (!Number.isSafeInteger(n)) fail('evaluate', 'INT_RANGE', path)
      return n
    }, left, right)
  }
  function expression(depth, min = 0) {
    if (depth > 64) limit()
    let result = primary(depth)
    while (peek() === '.' || peek() === '[') result = select(result, depth)
    while (precedence.get(peek()) >= min) {
      const op = next()
      result = binary(op, result, expression(depth + 1, precedence.get(op) + 1))
    }
    if (min === 0 && peek() === '?') {
      next()
      const test = result
      requireType(test.type === 'bool')
      const yes = expression(depth + 1)
      expect(':')
      const no = expression(depth + 1)
      requireType(sameType(yes.type, no.type))
      return node(yes.type, env => test.eval(env) ? yes.eval(env) : no.eval(env), test, yes, no)
    }
    return result
  }
  const program = expression(1)
  if (pos !== input.length) syntax()
  return { type: program.type, eval(frame) {
    const slot = frame != null && Object.getOwnPropertyDescriptor(frame, meter)
    const cost = slot ? slot.value : { remaining: 10_000_000, sizes: new WeakMap() }
    const counter = cost != null && Object.getOwnPropertyDescriptor(cost, 'remaining')
    if (!counter?.writable || !Number.isSafeInteger(counter.value) ||
        !(Object.getOwnPropertyDescriptor(cost, 'sizes')?.value instanceof WeakMap)) {
      fail('evaluate', 'EXPR_BUDGET', path)
    }
    return program.eval({ frame, cost })
  } }
}
