import { fail } from './error.mjs'

const MAX_UM = 10_000_000
const arity = { M: 3, L: 3, Q: 5, C: 7, Z: 1 }
const color = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

// Paint can come directly from a JS consumer, outside the design snapshot.
function data(owner, key, path, phase) {
  const field = Object.getOwnPropertyDescriptor(owner, key)
  if (!field?.enumerable || !Object.hasOwn(field, 'value')) fail(phase, 'PATH_TYPE', path + '/' + key)
  return field.value
}

function record(value, path, phase, names, optional) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) fail(phase, 'PATH_TYPE', path)
  for (const name of names) data(value, name, path, phase)
  for (const key of Reflect.ownKeys(value)) {
    if (key === optional) data(value, key, path, phase)
    else if (typeof key !== 'string') fail(phase, 'PATH_TYPE', path)
    else if (!names.includes(key)) fail(phase, 'PATH_FIELD', path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1'))
  }
}

function list(value, path, phase, min, max, code) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) fail(phase, 'PATH_TYPE', path)
  if (value.length < min || value.length > max) fail(phase, code, path)
  if (Reflect.ownKeys(value).length !== value.length + 1) fail(phase, 'PATH_TYPE', path)
}

export function validateCommands(commands, path, phase) {
  list(commands, path, phase, 2, 8192, 'PATH_LIMIT')
  let state = 'start'
  for (let i = 0; i < commands.length; i++) {
    const item = data(commands, i, path, phase)
    const at = path + '/' + i
    list(item, at, phase, 1, 7, 'PATH_COMMAND')
    const kind = data(item, 0, at, phase)
    if (typeof kind !== 'string' || !Object.hasOwn(arity, kind)) fail(phase, 'PATH_COMMAND', at + '/0')
    if (item.length !== arity[kind]) fail(phase, 'PATH_COMMAND', at)
    if (kind === 'M') {
      if (state === 'move') fail(phase, 'PATH_SEQUENCE', at)
      state = 'move'
    } else if (kind === 'Z') {
      if (state !== 'draw') fail(phase, 'PATH_SEQUENCE', at)
      state = 'start'
    } else {
      if (state === 'start') fail(phase, 'PATH_SEQUENCE', at)
      state = 'draw'
    }
    for (let j = 1; j < item.length; j++) {
      const n = data(item, j, at, phase)
      if (!Number.isInteger(n) || Math.abs(n) > MAX_UM) fail(phase, 'PATH_COORD', at + '/' + j)
    }
  }
  if (state === 'move') fail(phase, 'PATH_SEQUENCE', path + '/' + (commands.length - 1))
}

export function validatePath(op, path = '', phase = 'paint') {
  record(op, path, phase, ['op', 'commands', 'fill', 'fillRule'], 'stroke')
  if (op.op !== 'path') fail(phase, 'PATH_TYPE', path + '/op')
  validateCommands(op.commands, path + '/commands', phase)
  const hasStroke = Object.hasOwn(op, 'stroke')
  if (!color(op.fill) && !(op.fill === 'none' && hasStroke)) fail(phase, 'PATH_STYLE', path + '/fill')
  if (!['nonzero', 'evenodd'].includes(op.fillRule)) fail(phase, 'PATH_STYLE', path + '/fillRule')
  if (hasStroke) {
    const s = op.stroke
    const at = path + '/stroke'
    record(s, at, phase, ['color', 'width', 'join', 'cap'])
    if (!color(s.color)) fail(phase, 'PATH_STYLE', at + '/color')
    if (!Number.isInteger(s.width) || s.width < 1 || s.width > MAX_UM) fail(phase, 'PATH_STYLE', at + '/width')
    if (!['round', 'bevel'].includes(s.join)) fail(phase, 'PATH_STYLE', at + '/join')
    if (!['butt', 'round', 'square'].includes(s.cap)) fail(phase, 'PATH_STYLE', at + '/cap')
  }
}

// Expects validated input. The caller checks the resulting absolute coordinates.
export function translatePath(op, dx, dy) {
  const commands = op.commands.map(item => item.map((v, i) => i === 0 ? v : v + (i % 2 ? dx : dy)))
  const next = { op: 'path', commands, fill: op.fill, fillRule: op.fillRule }
  if (Object.hasOwn(op, 'stroke')) next.stroke = { ...op.stroke }
  return next
}

// The Bézier control hull bounds the curve. A square cap can project its
// half-diagonal onto an axis. Round and bevel joins need at most half a width.
export function pathBounds(op) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const item of op.commands) {
    for (let i = 1; i < item.length; i += 2) {
      left = Math.min(left, item[i])
      right = Math.max(right, item[i])
      top = Math.min(top, item[i + 1])
      bottom = Math.max(bottom, item[i + 1])
    }
  }
  const s = Object.hasOwn(op, 'stroke') && op.stroke
  const margin = s ? Math.ceil(s.width / (s.cap === 'square' ? Math.SQRT2 : 2)) : 0
  return [left - margin, top - margin, right + margin, bottom + margin]
}

// The page encoder passes checked=true only after validating the full Paint document.
export function pathSVG(op, checked = false) {
  if (checked !== true) validatePath(op)
  const d = op.commands.map(item => item.join(' ')).join(' ')
  const fill = op.fill === 'none' ? 'none' : op.fill.toUpperCase()
  const s = Object.hasOwn(op, 'stroke') && op.stroke
  const stroke = s ? ` stroke="${s.color.toUpperCase()}" stroke-width="${s.width}"` +
    ` stroke-linejoin="${s.join}" stroke-linecap="${s.cap}"` : ''
  return `<path d="${d}" fill="${fill}" fill-rule="${op.fillRule}"${stroke}/>`
}
