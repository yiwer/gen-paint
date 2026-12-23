import { fail } from './error.mjs'
import { compileExpr, sameType } from './values.mjs'

// Carried by compiler scope spreads. Never a CEL variable or a runtime frame member.
export const dynamic = Symbol('design/0.4')

export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const identifier = value => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value)
export const color = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

export function fields(value, path, required, optional = []) {
  if (!record(value)) fail('compile', 'OBJECT', path)
  for (const key of required) if (!Object.hasOwn(value, key)) fail('compile', 'REQUIRED', path + '/' + key)
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) fail('compile', 'UNKNOWN_FIELD', path + '/' + key.replaceAll('~','~0').replaceAll('/','~1'))
  }
}

export function integer(n, path, min = 1, max = 10000000, phase = 'compile') {
  if (!Number.isSafeInteger(n) || n < min || n > max) fail(phase, 'RANGE', path)
  return n
}

export function tuple(v, path, size, min = 0) {
  if (!Array.isArray(v) || v.length !== size) fail('compile', 'TUPLE', path)
  return v.map((n,i) => integer(n, path + '/' + i, min))
}

// The public interface accepts JSON values, not source text or live host objects.
export function snapshot(value, phase) {
  let remaining = 200000
  let units = 4000000
  function copy(x, depth) {
    if (--remaining < 0 || depth > 64) fail(phase, 'VALUE_LIMIT', '')
    if (typeof x === 'string') {
      if ((units -= x.length) < 0) fail(phase, 'VALUE_LIMIT', '')
      if (!x.isWellFormed()) fail(phase, 'NOT_JSON', '')
      return x
    }
    if (x === null || typeof x === 'boolean' || Number.isSafeInteger(x)) return x
    function child(key) {
      const field = Object.getOwnPropertyDescriptor(x, key)
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) fail(phase, 'NOT_JSON', '')
      return copy(field.value, depth + 1)
    }
    if (Array.isArray(x)) {
      if (x.length > remaining) fail(phase, 'VALUE_LIMIT', '')
      if (Object.getPrototypeOf(x) !== Array.prototype || Reflect.ownKeys(x).length !== x.length + 1) {
        fail(phase, 'NOT_JSON', '')
      }
      return Object.freeze(Array.from({length:x.length}, (_,i) => child(i)))
    }
    if (!record(x) || ![Object.prototype, null].includes(Object.getPrototypeOf(x))) fail(phase, 'NOT_JSON', '')
    const target = Object.create(null)
    for (const key of Reflect.ownKeys(x)) {
      if (typeof key !== 'string') fail(phase, 'NOT_JSON', '')
      if ((units -= key.length) < 0) fail(phase, 'VALUE_LIMIT', '')
      if (!key.isWellFormed()) fail(phase, 'NOT_JSON', '')
      target[key] = child(key)
    }
    return Object.freeze(target)
  }
  return copy(value, 0)
}

const reserved = new Set(['root','facts','box','page','props','true','false','null','in','size','string'])

export function alias(name, env, path) {
  if (env[dynamic]?.version==='cel-core/0.3' && ['views','present','orValue'].includes(name)) fail('compile','SCOPE',path)
  if (!identifier(name) || reserved.has(name) || Object.hasOwn(env,name)) fail('compile','SCOPE',path)
  if (Object.keys(env).length>=64) fail('compile','SCOPE_LIMIT',path)
}

export function expression(source, env, path) {
  fields(source, path, ['cel'])
  if (typeof source.cel !== 'string') fail('compile', 'EXPR_SYNTAX', path + '/cel')
  if (!env[dynamic]) return compileExpr(source.cel, env, path + '/cel')
  const { [dynamic]: bindings, ...scope } = env
  const program = compileExpr(source.cel,scope,path+'/cel',bindings.version ?? 'cel-core/0.2')
  bindings.set(path,{source:source.cel,type:program.type,scope})
  return program
}

export function dimensions(items, count, env, path) {
  if (!Array.isArray(items) || items.length!==count) fail('compile','TUPLE',path)
  const parts = items.map((item,i)=>binding(item,'int',env,path+'/'+i,n=>n>=0 && n<=10000000))
  return frame=>parts.map(part=>part(frame))
}

export function binding(source, type, env, path, accept = () => true) {
  if (!record(source)) {
    if (typeof type!=='string' || typeof source !== ({ string: 'string', int: 'number', bool: 'boolean' })[type] ||
        !accept(source)) fail('compile', 'LITERAL', path)
    return () => source
  }
  const program = expression(source,env,path)
  if (!sameType(program.type,type)) fail('compile', 'BINDING_TYPE', path)
  return frame => {
    const result = program.eval(frame)
    if (!accept(result)) fail('evaluate', 'PROPERTY_RANGE', path)
    return result
  }
}

export function repeat(spec, env, path) {
  fields(spec, path, ['list', 'as', 'key'])
  const alias = spec.as
  if (!identifier(alias) || ['root','box','facts','true','false','in','null'].includes(alias) ||
      Object.hasOwn(env, alias)) fail('compile', 'SCOPE', path + '/as')
  if (typeof spec.list !== 'string') fail('compile', 'EXPR_SYNTAX', path + '/list')
  if (typeof spec.key !== 'string') fail('compile', 'EXPR_SYNTAX', path + '/key')
  const list = compileExpr(spec.list, env, path + '/list')
  if (!list.type?.list) fail('compile', 'EXPECTED_LIST', path + '/list')
  const inner = { ...env, [alias]: list.type.list }
  const key = compileExpr(spec.key, inner, path + '/key')
  if (key.type !== 'string' && !key.type?.id) fail('compile', 'KEY_TYPE', path + '/key')
  return {
    inner,
    entries(frame, budget) {
      const rows = list.eval(frame)
      budget.take(rows.length, path)
      const seen = new Set()
      return rows.map(row => {
        const local = { ...frame, [alias]: row }
        const k = key.eval(local)
        if (!k.length || k.length > 128) fail('evaluate', 'KEY_SIZE', path + '/key')
        if (seen.has(k)) fail('evaluate', 'DUPLICATE_OCCURRENCE', path + '/key', k)
        seen.add(k)
        return { local, key: k }
      })
    },
  }
}
