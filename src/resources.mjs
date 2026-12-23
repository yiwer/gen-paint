import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { types } from 'node:util'
import { crc32, inflateSync } from 'node:zlib'
import { fail } from './error.mjs'

const MiB = 1024 * 1024
const MAX_FILE = 32 * MiB
const MAX_PIXELS = 16_777_216
const images = new Set(['image/png', 'image/jpeg'])
const fonts = new Set(['font/ttf', 'font/otf'])
const descriptorKeys = ['kind', 'mediaType', 'sha256', 'uri']
const imageKeys = ['mediaType', 'sha256', 'width', 'height', 'base64']
const pointer = (path, key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')

// Validate descriptors before reading values. A locator is data, never a request.
function keys(value, phase, path, fields) {
  const reject = () => fail(phase, 'RESOURCE_SHAPE', path)
  if (!value || typeof value !== 'object' || types.isProxy(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) reject()
  const names = Reflect.ownKeys(value)
  if (fields && names.length !== fields.length) reject()
  if (!fields && names.length > 64) fail(phase, 'RESOURCE_LIMIT', path)
  for (const name of names) {
    const desc = Object.getOwnPropertyDescriptor(value, name)
    if (typeof name !== 'string' || !desc.enumerable || !Object.hasOwn(desc, 'value') ||
        (fields && !fields.includes(name))) reject()
  }
  return names.sort()
}

function checkHash(file, expected, phase, path) {
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected) ||
      createHash('sha256').update(file).digest('hex') !== expected) {
    fail(phase, 'RESOURCE_HASH', path + '/sha256')
  }
}

const typedArray = Object.getPrototypeOf(Uint8Array.prototype)
const byteLength = Object.getOwnPropertyDescriptor(typedArray, 'byteLength').get
const backing = Object.getOwnPropertyDescriptor(typedArray, 'buffer').get

/** Resolve the entire closed manifest once, before any data-dependent execution. */
export function linkResources(manifest, bytes = {}) {
  const ids = keys(manifest, 'link', '/resources')
  const supplied = keys(bytes, 'link', '/resources')
  const linked = new Map()
  let remaining = 40 * MiB, pixels = 4 * MAX_PIXELS
  for (const id of ids) {
    const path = pointer('/resources', id)
    if (id.length>128 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) fail('link', 'RESOURCE_ID', path)
    const entry = manifest[id]
    keys(entry, 'link', path, descriptorKeys)
    const { kind, mediaType, uri, sha256 } = entry
    if (!(kind === 'font' && fonts.has(mediaType) || kind === 'image' && images.has(mediaType))) {
      fail('link', 'RESOURCE_KIND', path + '/mediaType')
    }
    if (typeof uri !== 'string' || !uri.length || uri.length > 2048 ||
        /[\s\x00-\x1f\x7f-\x9f]/.test(uri) || !uri.isWellFormed()) fail('link', 'RESOURCE_URI', path + '/uri')
    if (!Object.hasOwn(bytes, id)) fail('link', 'RESOURCE_MISSING', path)
    const view = bytes[id]
    if (!types.isUint8Array(view) || types.isSharedArrayBuffer(backing.call(view))) fail('link', 'RESOURCE_BYTES', path)
    const size = byteLength.call(view)
    if (!size || size > MAX_FILE || (remaining -= size) < 0) fail('link', 'RESOURCE_LIMIT', path)
    const copy = new Uint8Array(view)
    const file = Buffer.from(copy.buffer)
    checkHash(file, sha256, 'link', path)
    const result = { kind, mediaType, sha256, uri, bytes: copy }
    if (kind === 'font') font(file, mediaType, path)
    else {
      const dimensions = image(file, mediaType, 'link', path, pixels)
      pixels -= dimensions.width * dimensions.height
      Object.assign(result, dimensions)
    }
    linked.set(id, result)
  }
  for (const id of supplied) {
    if (!linked.has(id)) fail('link', 'RESOURCE_EXTRA', pointer('/resources', id))
  }
  return linked
}

/** Inspect a standalone Paint image. No source document, resolver or font is needed. */
export function validateImageAsset(asset, path = '') {
  keys(asset, 'paint', path, imageKeys)
  const { mediaType, base64, sha256 } = asset
  if (!images.has(mediaType)) fail('paint', 'RESOURCE_KIND', path + '/mediaType')
  if (typeof base64 !== 'string' || !base64.length || base64.length % 4) fail('paint', 'IMAGE_BASE64', path + '/base64')
  if (base64.length > Math.ceil(MAX_FILE / 3) * 4) fail('paint', 'RESOURCE_LIMIT', path)
  const file = Buffer.from(base64, 'base64')
  if (file.length > MAX_FILE) fail('paint', 'RESOURCE_LIMIT', path)
  if (file.toString('base64') !== base64) fail('paint', 'IMAGE_BASE64', path + '/base64')
  checkHash(file, sha256, 'paint', path)
  const { width, height } = image(file, mediaType, 'paint', path, MAX_PIXELS)
  if (asset.width !== width || asset.height !== height) fail('paint', 'IMAGE_DIMENSIONS', path)
  return file.length
}

function font(file, type, path) {
  const bad = () => fail('link', 'FONT_FORMAT', path)
  const trueType = type === 'font/ttf'
  if (file.length < 12 || file.readUInt32BE(0) !== (trueType ? 0x10000 : 0x4f54544f)) bad()
  const count = file.readUInt16BE(4)
  const first = 12 + 16 * count
  if (first > file.length || count > 4095) bad()
  const tables = new Map()
  let last = ''
  for (let i = 12; i < first; i += 16) {
    const tag = file.toString('latin1', i, i + 4)
    const start = file.readUInt32BE(i + 8), size = file.readUInt32BE(i + 12)
    if (!/^[\x20-\x7e]{4}$/.test(tag) || tag <= last || start < first || start % 4 || start + size > file.length) bad()
    last = tag
    tables.set(tag, file.subarray(start, start + size))
  }
  let end = first
  for (const data of [...tables.values()].sort((a, b) => a.byteOffset - b.byteOffset)) {
    if (data.byteOffset < end) bad()
    end = data.byteOffset + data.length
  }
  for (const tag of ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post']) {
    if (!tables.get(tag)?.length) bad()
  }
  const head = tables.get('head'), hhea = tables.get('hhea'), maxp = tables.get('maxp')
  if (head.length < 54 || hhea.length < 36 || maxp.length < 6 || head.readUInt32BE(12) !== 0x5f0f3cf5) bad()
  const units = head.readUInt16BE(18), glyphs = maxp.readUInt16BE(4), metrics = hhea.readUInt16BE(34)
  if (units < 16 || units > 16384 || !metrics || metrics > glyphs ||
      tables.get('hmtx').length < 2 * (metrics + glyphs)) bad()
  if (trueType) {
    if (tables.has('CFF ') || tables.has('CFF2')) bad()
    const format = head.readUInt16BE(50), loca = tables.get('loca'), glyf = tables.get('glyf')
    if (format > 1 || !loca || !glyf || loca.length < (glyphs + 1) * (format ? 4 : 2)) bad()
    let previous = 0
    for (let i = 0; i <= glyphs; i++) {
      const offset = format ? loca.readUInt32BE(i * 4) : 2 * loca.readUInt16BE(i * 2)
      if (offset < previous || offset > glyf.length) bad()
      previous = offset
    }
  } else if (tables.has('glyf') || tables.has('loca') ||
             Boolean(tables.get('CFF ')?.length) === Boolean(tables.get('CFF2')?.length)) bad()
}

function image(file, type, phase, path, remaining) {
  const bad = () => fail(phase, 'IMAGE_FORMAT', path)
  function size(width, height) {
    if (!width || !height || width > 16384 || height > 16384 || width * height > Math.min(MAX_PIXELS, remaining)) {
      fail(phase, 'IMAGE_LIMIT', path)
    }
    return { width, height }
  }
  return type === 'image/png' ? png(file, size, bad) : jpeg(file, size, bad)
}

const sRGB = [31270,32900,64000,33000,30000,60000,15000,6000]

function png(file, size, bad) {
  if (file.toString('hex', 0, 8) !== '89504e470d0a1a0a') bad()
  const data = [], seen = new Set()
  let dimensions, stride, count = 0
  for (let p = 8; p + 12 <= file.length;) {
    const n = file.readUInt32BE(p), type = file.toString('latin1', p + 4, p + 8)
    if (++count > 4096 || p + n + 12 > file.length ||
        crc32(file.subarray(p + 4, p + 8 + n)) !== file.readUInt32BE(p + 8 + n)) bad()
    const chunk = file.subarray(p + 8, p + 8 + n)
    p += n + 12
    if (type !== 'IDAT' && seen.has(type)) bad()
    seen.add(type)
    if (type === 'IHDR') {
      if (count !== 1 || n !== 13 || chunk[8] !== 8 || chunk[10] || chunk[11] || chunk[12]) bad()
      dimensions = size(chunk.readUInt32BE(0), chunk.readUInt32BE(4))
      const channels = [1,0,3,0,2,0,4][chunk[9]]
      if (!channels) bad()
      stride = 1 + dimensions.width * channels
    } else if (!dimensions) bad()
    else if (type === 'IDAT') data.push(chunk)
    else if (type === 'IEND') {
      if (n || p !== file.length || !data.length) bad()
      const expected = stride * dimensions.height
      const compressed = data.length === 1 ? data[0] : Buffer.concat(data)
      let result
      try {
        result = inflateSync(compressed, { maxOutputLength: expected, info: true })
      } catch { bad() }
      if (result.buffer.length !== expected || result.engine.bytesWritten !== compressed.length) bad()
      for (let row = 0; row < expected; row += stride) if (result.buffer[row] > 4) bad()
      return dimensions
    } else if (data.length) bad()
    else if (type === 'sRGB') {
      if (n !== 1 || chunk[0] > 3) bad()
    } else if (type === 'pHYs') {
      if (n !== 9 || chunk[8] > 1 || !chunk.readUInt32BE(0) || chunk.readUInt32BE(0) !== chunk.readUInt32BE(4)) bad()
    } else if (type === 'gAMA') {
      if (n !== 4 || chunk.readUInt32BE(0) !== 45455) bad()
    } else if (type === 'cHRM') {
      if (n !== 32 || sRGB.some((v, i) => chunk.readUInt32BE(4 * i) !== v)) bad()
    } else bad()
  }
  bad()
}

// A lookup byte pair stores the Huffman code length and DC/AC symbol.
// Reject oversubscribed trees and any code consisting entirely of 1 bits.
function huffman(data, offset, tables, bad) {
  const id = data[offset++]
  if (![0,1,16,17].includes(id) || tables.has(id) || offset + 16 > data.length) bad()
  const tree = new Uint16Array(65536)
  let start = 0, next = offset + 16
  for (let bits = 1; bits <= 16; bits++) {
    const width = 1 << (16 - bits)
    for (let k = 0; k < data[offset + bits - 1]; k++) {
      if (start + width >= 65536 || next >= data.length || next - offset >= 272) bad()
      const value = data[next++]
      if (id < 16 ? value > 11 : (value & 15) > 10 || (!(value & 15) && value !== 0 && value !== 240)) bad()
      tree.fill((bits << 8) | value, start, start + width)
      start += width
    }
  }
  if (!start) bad()
  tables.set(id, tree)
  return next
}

// Consume every coefficient code and its amplitude bits without reconstructing pixels.
function scan(data, mcus, blocks, bad) {
  let p = 0, bits = 0, available = 0
  function fill(min) {
    while (available < min && p < data.length) {
      const octet = data[p++]
      if (octet === 255 && data[p++] !== 0) bad()
      bits = (bits << 8) | octet
      available += 8
    }
  }
  function code(table) {
    fill(16)
    const prefix = available >= 16 ? bits >>> (available - 16) : bits << (16 - available)
    const item = table[prefix & 65535]
    const length = item >>> 8
    if (!length || length > available) bad()
    available -= length
    const extra = item & 15
    fill(extra)
    if ((available -= extra) < 0) bad()
    return item & 255
  }
  for (let i = 0; i < mcus; i++) {
    for (const [dc, ac] of blocks) {
      code(dc)
      let k = 1
      while (k < 64) {
        const value = code(ac)
        if (!value) break
        k += 1 + (value >>> 4)
        if (k > 64) bad()
      }
    }
  }
  const mask = (1 << available) - 1
  if (p !== data.length || available > 7 || (bits & mask) !== mask) bad()
}

function jpeg(file, size, bad) {
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8 || file.readUInt16BE(file.length - 2) !== 0xffd9) bad()
  const quant = new Set(), tables = new Map(), channels = []
  let dimensions, mcus
  for (let p = 2; p + 4 <= file.length - 2;) {
    const marker = file.readUInt16BE(p), length = file.readUInt16BE(p + 2)
    if (length <= 2 || p + 2 + length > file.length - 2 || (p === 2) !== (marker === 0xffe0)) bad()
    const d = file.subarray(p + 4, p + 2 + length)
    p += 2 + length
    if (marker === 0xffe0) {
      if (d.length !== 14 || d.toString('latin1',0,5) !== 'JFIF\0' || d[5] !== 1 || d[6] > 2 ||
          d[7] > 2 || !d.readUInt16BE(8) || d.readUInt16BE(8) !== d.readUInt16BE(10) || d[12] || d[13]) bad()
    } else if (marker === 0xffdb) {
      if (d.length % 65) bad()
      for (let i = 0; i < d.length; i += 65) {
        if (d[i] > 3 || quant.has(d[i]) || d.subarray(i+1, i+65).includes(0)) bad()
        quant.add(d[i])
      }
    } else if (marker === 0xffc4) {
      for (let i = 0; i < d.length;) i = huffman(d, i, tables, bad)
    } else if (marker === 0xffc0) {
      const n = d[5]
      if (dimensions || d[0] !== 8 || (n !== 1 && n !== 3) || d.length !== 6 + n * 3) bad()
      dimensions = size(d.readUInt16BE(3), d.readUInt16BE(1))
      for (let i = 0; i < n; i++) {
        const sampling = d[7 + i*3]
        if (d[6 + i*3] !== i + 1 || ![17,18,33,34].includes(sampling) || (i && sampling !== 17)) bad()
        const x = n === 1 ? 1 : sampling >>> 4, y = n === 1 ? 1 : sampling & 15
        if (!i) mcus = Math.ceil(dimensions.width / (8*x)) * Math.ceil(dimensions.height / (8*y))
        channels.push({ count:x*y, quant:d[8 + i*3] })
      }
    } else if (marker === 0xffda) {
      if (!dimensions || d.length !== 4 + channels.length*2 || d[0] !== channels.length ||
          d.at(-3) !== 0 || d.at(-2) !== 63 || d.at(-1) !== 0) bad()
      const blocks = []
      for (const [i, channel] of channels.entries()) {
        const id = d[2 + i*2]
        if (d[1 + i*2] !== i + 1 || !quant.has(channel.quant) || ![0,1,16,17].includes(id)) bad()
        const dc = tables.get(id >>> 4), ac = tables.get(16 + (id & 15))
        if (!dc || !ac) bad()
        for (let j = 0; j < channel.count; j++) blocks.push([dc, ac])
      }
      scan(file.subarray(p,file.length - 2), mcus, blocks, bad)
      return dimensions
    } else bad()
  }
  bad()
}
