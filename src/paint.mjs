import { fail } from './error.mjs'
import { validatePath, validateCommands, pathSVG } from './path.mjs'
import { validateImageAsset } from './resources.mjs'

const MAX_UM = 10_000_000
const coord = (n, path) => integer(n, path, -MAX_UM, MAX_UM)
const size = (n, path) => integer(n, path, 1, MAX_UM)
const opacity = (n, path) => integer(n, path, 0, 1000)
const box = { x: coord, y: coord, width: size, height: size }
const opFields = {
  rect: { ...box, fill: brush },
  circle: { cx: coord, cy: coord, r: size, fill: brush },
  layer: { opacity, ops: children },
  clip: { ...box, ops: children },
}

function fields(value, names, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail('paint', 'PAINT_TYPE', path, 'object')
  }
  for (const name of names) {
    const property = Object.getOwnPropertyDescriptor(value, name)
    if (!property) fail('paint', 'PAINT_MISSING_FIELD', path + '/' + name)
    if (!property.enumerable || !Object.hasOwn(property, 'value')) fail('paint', 'PAINT_TYPE', path + '/' + name)
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') fail('paint', 'PAINT_TYPE', path)
    if (!names.includes(key)) {
      const escaped = key.replaceAll('~', '~0').replaceAll('/', '~1')
      fail('paint', 'PAINT_UNKNOWN_FIELD', path + '/' + escaped)
    }
  }
}

function integer(n, path, min, max) {
  if (!Number.isInteger(n)) fail('paint', 'PAINT_TYPE', path, 'integer')
  if (n < min || n > max) fail('paint', 'PAINT_RANGE', path)
}

function color(value, path) {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    fail('paint', 'PAINT_COLOR', path)
  }
}

function brush(value, path) {
  if (typeof value === 'string') return color(value, path)
  fields(value, ['kind', 'x1', 'x2', 'from', 'to'], path)
  if (value.kind !== 'linear') fail('paint', 'PAINT_GRADIENT', path + '/kind')
  coord(value.x1, path + '/x1')
  coord(value.x2, path + '/x2')
  if (value.x1 >= value.x2) fail('paint', 'PAINT_GRADIENT', path + '/x2')
  color(value.from, path + '/from')
  color(value.to, path + '/to')
}

function array(values, path, min, max) {
  if (!Array.isArray(values) || Object.getPrototypeOf(values) !== Array.prototype) {
    fail('paint', 'PAINT_TYPE', path, 'array')
  }
  if (values.length < min || values.length > max) fail('paint', 'PAINT_LIMIT', path)
  // Array indices and the built-in length field are the only allowed own keys.
  if (Reflect.ownKeys(values).length !== values.length + 1) fail('paint', 'PAINT_TYPE', path)
}

function entry(values, index, path) {
  const item = Object.getOwnPropertyDescriptor(values, index)
  if (!item?.enumerable || !Object.hasOwn(item, 'value')) fail('paint', 'PAINT_TYPE', path)
  return item.value
}

function table(value, max, path, check) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) fail('paint','PAINT_TYPE',path)
  const ids = Reflect.ownKeys(value)
  if (ids.length > max) fail('paint','PAINT_LIMIT',path)
  for (const id of ids) {
    if (typeof id !== 'string' || id.length>128 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) fail('paint','PAINT_ID',path)
    check(entry(value,id,path), path+'/'+id)
  }
}

function countCommands(commands, budget, at) {
  if ((budget.commands -= commands.length) < 0) fail('paint','PATH_LIMIT',at)
}

function publicationOp(item, op, at, budget) {
  if (op === 'path') {
    validatePath(item,at)
    countCommands(item.commands,budget,at)
    return true
  }
  if (op !== 'image' && op !== 'outline') return false
  const image = op === 'image'
  const ref = image ? 'asset' : 'ref'
  fields(item, image ? ['op',ref,'x','y','width','height'] : ['op',ref,'x','y','fill'], at)
  coord(item.x,at+'/x')
  coord(item.y,at+'/y')
  if (typeof item[ref] !== 'string' || !Object.hasOwn(image ? budget.assets : budget.outlines,item[ref])) {
    fail('paint','PAINT_REFERENCE',at+'/'+ref)
  }
  if (image) {
    size(item.width,at+'/width')
    size(item.height,at+'/height')
  } else color(item.fill,at+'/fill')
  return true
}

// Count every operation across pages, including transparent and clipped descendants.
function children(ops, path, budget, depth) {
  array(ops, path, 0, depth > 32 ? 0 : budget.remaining)
  budget.remaining -= ops.length
  for (let i = 0; i < ops.length; i++) {
    const at = path + '/' + i
    const item = entry(ops, i, at)
    const op = item && Object.getOwnPropertyDescriptor(item, 'op')?.value
    if (budget.assets && publicationOp(item,op,at,budget)) continue
    if (typeof op !== 'string' || !Object.hasOwn(opFields, op)) fail('paint', 'PAINT_OPCODE', at + '/op')
    const checks = opFields[op]
    const names = Object.keys(checks)
    fields(item, ['op', ...names], at)
    for (const name of names) checks[name](item[name], at + '/' + name, budget, depth + 1)
  }
}

/** Validate a decoded Paint document without constructing an SVG. */
export function validatePaint(paint) {
  const rich = paint != null && Object.getOwnPropertyDescriptor(paint,'version')?.value === 'paint/0.2'
  fields(paint, rich ? ['version','pages','assets','outlines'] : ['version','pages'], '')
  if (!rich && paint.version !== 'paint/0.1') fail('paint', 'PAINT_VERSION', '/version')
  array(paint.pages, '/pages', 1, 512)
  const budget = { remaining:rich ? 50000 : 200000, commands:200000 }
  if (rich) {
    budget.assets = paint.assets
    budget.outlines = paint.outlines
    let bytes = 0, pixels = 0
    table(paint.assets,64,'/assets',(v,at) => {
      bytes += validateImageAsset(v,at)
      pixels += v.width*v.height
      if (bytes > 32*1024*1024 || pixels > 67108864) fail('paint','RESOURCE_LIMIT',at)
    })
    table(paint.outlines,50000,'/outlines',(commands,at) => {
      validateCommands(commands,at,'paint')
      countCommands(commands,budget,at)
    })
  }
  for (let i = 0; i < paint.pages.length; i++) {
    const at = '/pages/' + i
    const page = entry(paint.pages, i, at)
    fields(page, ['width', 'height', 'ops'], at)
    size(page.width, at + '/width')
    size(page.height, at + '/height')
    children(page.ops, at + '/ops', budget, 1)
  }
}

function bounds({ x, y, width, height }) {
  return `x="${x}" y="${y}" width="${width}" height="${height}"`
}

function encodePage({ width, height, ops }, paint) {
  const images = new Map(), shapes = new Map()
  const defs = []
  const body = []

  function fill(value) {
    if (typeof value === 'string') return value.toUpperCase()
    const id = 'g' + defs.length
    defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${value.x1}" y1="0" x2="${value.x2}" y2="0" spreadMethod="pad">` +
      `<stop offset="0" stop-color="${value.from.toUpperCase()}"/><stop offset="1" stop-color="${value.to.toUpperCase()}"/></linearGradient>`)
    return `url(#${id})`
  }

  function draw(items) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      switch (item.op) {
        case 'rect': {
          // A single nonzero path avoids AA seams between adjacent opaque runs.
          // Never cross a paint, group, or clip boundary.
          let end = i + 1
          if (typeof item.fill === 'string') {
            while (end < items.length && items[end].op === 'rect' && items[end].fill === item.fill) end++
          }
          if (end === i + 1) body.push(`<rect ${bounds(item)} fill="${fill(item.fill)}"/>`)
          else {
            const d = items.slice(i,end).map(r => `M${r.x} ${r.y}h${r.width}v${r.height}h-${r.width}Z`).join('')
            body.push(`<path fill="${fill(item.fill)}" fill-rule="nonzero" d="${d}"/>`)
            i = end - 1
          }
          break
        }
        case 'image': {
          const key = item.asset
          if (!images.has(key)) {
            const id = 'i'+defs.length
            const image = paint.assets[key]
            defs.push(`<image id="${id}" width="1" height="1" preserveAspectRatio="none" href="data:${image.mediaType};base64,${image.base64}"/>`)
            images.set(key,id)
          }
          body.push(`<use href="#${images.get(key)}" transform="translate(${item.x} ${item.y}) scale(${item.width} ${item.height})"/>`)
          break
        }
        case 'outline': {
          const key = item.ref
          if (!shapes.has(key)) {
            const id = 'o'+defs.length
            const d = paint.outlines[key].map(c=>c.join(' ')).join(' ')
            defs.push(`<path id="${id}" d="${d}" fill-rule="nonzero"/>`)
            shapes.set(key,id)
          }
          body.push(`<use href="#${shapes.get(key)}" x="${item.x}" y="${item.y}" fill="${item.fill.toUpperCase()}"/>`)
          break
        }
        case 'path': body.push(pathSVG(item,true)); break
        case 'circle':
          body.push(`<circle cx="${item.cx}" cy="${item.cy}" r="${item.r}" fill="${fill(item.fill)}"/>`)
          break
        case 'layer':
          body.push(`<g opacity="${item.opacity / 1000}" style="isolation:isolate">`)
          draw(item.ops)
          body.push('</g>')
          break
        case 'clip': {
          const id = 'c' + defs.length
          defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><rect ${bounds(item)}/></clipPath>`)
          body.push(`<g clip-path="url(#${id})">`)
          draw(item.ops)
          body.push('</g>')
          break
        }
      }
    }
  }

  draw(ops)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width / 1000}mm" height="${height / 1000}mm" ` +
    `viewBox="0 0 ${width} ${height}" overflow="hidden" color-interpolation="sRGB">` +
    (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + body.join('') + '</svg>'
}

/** Produce one independent SVG per page, preserving page and operation order. */
export function encodeSVG(paint) {
  validatePaint(paint)
  return encodeSelection(paint,paint.pages)
}

/** A range limits encoding cost only. Validate all pages before any output. */
export function encodeSVGRange(paint,start,end) {
  validatePaint(paint)
  if (!Number.isInteger(start) || !Number.isInteger(end) || start<0 ||
      end<=start || end>paint.pages.length) fail('paint','SVG_RANGE','/pages')
  return encodeSelection(paint,paint.pages.slice(start,end))
}

function encodeSelection(paint,pages) {
  if (paint.version==='paint/0.2') {
    // Each page must stand alone. Charge repeated definitions across pages
    // before constructing any strings, even when the Paint table is tiny.
    let remaining = 96*1024*1024
    for (const page of pages) {
      const images = new Set(), refs = new Set()
      function walk(ops) {
        for (const op of ops) {
          if (op.ops) walk(op.ops)
          if (op.op==='image') images.add(op.asset)
          if (op.op==='outline') refs.add(op.ref)
        }
      }
      walk(page.ops)
      for (const id of images) remaining -= paint.assets[id].base64.length
      for (const id of refs) remaining -= paint.outlines[id].length*64
      if (remaining < 0) fail('paint','SVG_LIMIT','/pages')
    }
  }
  return pages.map(page => encodePage(page,paint))
}
