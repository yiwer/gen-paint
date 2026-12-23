import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { linkResources, validateImageAsset } from '../src/resources.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const fixture = name => readFileSync(new URL('../examples/assets/' + name, import.meta.url))
const descriptor = (data, mediaType = 'image/png') => ({
  kind: mediaType.startsWith('font/') ? 'font' : 'image',
  uri: 'https://example.invalid/asset', mediaType, sha256: hash(data),
})
const asset = bytes => ({ mediaType:'image/png', width:2, height:1, sha256:hash(bytes), base64:bytes.toString('base64') })
const rejects = (fn, code, path = '/resources/x', phase = 'link') =>
  assert.throws(fn, {name:'DesignError', phase, code, path})

function chunk(name, data = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(data.length + 12)
  bytes.writeUInt32BE(data.length)
  bytes.write(name, 4)
  data.copy(bytes, 8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)), bytes.length - 4)
  return bytes
}

function png({ width = 2, height = 1, extra = [], compressed, filter = 0 } = {}) {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height,4)
  head[8] = 8
  head[9] = 6
  const d = compressed ?? deflateSync(Buffer.from([filter, 1, 2, 3, 4, 5, 6, 7, 8]))
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...extra,
    chunk('IDAT', d.subarray(0, 2)), chunk('IDAT', d.subarray(2)), chunk('IEND')])
}

test('resource lookup captures exactly the supplied byte view, independent of URI or subsequent writes', () => {
  const file = png({extra:[chunk('sRGB',Buffer.from([0]))]})
  const view = Buffer.concat([Buffer.from('!'),file,Buffer.from('?')]).subarray(1,-1)
  const entry = descriptor(file)
  const manifest = Object.assign(Object.create(null), { ['__proto__']:entry, second:entry })
  const linked = linkResources(manifest, { second:view, ['__proto__']:view })
  view.fill(0)
  entry.uri = 'changed'
  const image = linked.get('__proto__')
  assert.equal(image.uri, 'https://example.invalid/asset')
  assert.deepEqual(image.bytes, new Uint8Array(file))
  assert.equal(image.bytes.buffer.byteLength, file.length)
  assert.deepEqual([image.width,image.height], [2,1])
  assert.notEqual(image.bytes.buffer, linked.get('second').bytes.buffer)
  assert.equal(validateImageAsset(asset(file), '/assets/x'), file.length)
})

test('link checks the entire closed manifest including unused assets and escaped names', () => {
  const x = png(), entry = descriptor(x)
  assert.equal(linkResources({},{}).size, 0)
  rejects(() => linkResources({x:entry}), 'RESOURCE_MISSING')
  rejects(() => linkResources({}, {x}), 'RESOURCE_EXTRA')
  rejects(() => linkResources({'a~/b':entry},{}), 'RESOURCE_ID', '/resources/a~0~1b')
  rejects(() => linkResources({x:{...entry, src:entry.uri}}, {x}), 'RESOURCE_SHAPE')
  rejects(() => linkResources({x:{...entry, uri:'a b'}}, {x}), 'RESOURCE_URI', '/resources/x/uri')
  rejects(() => linkResources({x:{...entry, kind:'font'}}, {x}), 'RESOURCE_KIND', '/resources/x/mediaType')
  rejects(() => linkResources({x:{...entry, sha256:'0'.repeat(64)}}, {x}), 'RESOURCE_HASH', '/resources/x/sha256')
  rejects(() => linkResources({x:entry}, {x:new Uint8Array(0)}), 'RESOURCE_LIMIT')
  const many = Object.fromEntries(Array.from({length:65}, (_,i) => ['i'+i,entry]))
  rejects(() => linkResources(many, {}), 'RESOURCE_LIMIT', '/resources')
})

test('aliases consume the byte budget once per declaration even when they share one view', () => {
  const bytes = fixture('fonts/han.ttf')
  const firstOver = Math.floor(40 * 1024 * 1024 / bytes.length)
  assert.ok(firstOver < 64)
  const key = i => 'f' + String(i).padStart(2,'0')
  const many = value => Object.fromEntries(Array.from({length:firstOver + 1}, (_,i) => [key(i),value]))
  rejects(() => linkResources(many(descriptor(bytes,'font/ttf')), many(bytes)),
    'RESOURCE_LIMIT', '/resources/' + key(firstOver))
})

test('link never invokes data accessors or accepts shared memory', () => {
  const x = png(), entry = descriptor(x)
  const unexpected = () => assert.fail('accessor ran')
  rejects(() => linkResources({get x(){unexpected()}}, {x}), 'RESOURCE_SHAPE', '/resources')
  rejects(() => linkResources({x:entry}, {get x(){unexpected()}}), 'RESOURCE_SHAPE', '/resources')
  rejects(() => linkResources({x:{...entry,get sha256(){unexpected()}}}, {x}), 'RESOURCE_SHAPE')
  rejects(() => linkResources({x:entry}, {x:new Uint8Array(new SharedArrayBuffer(x.length))}), 'RESOURCE_BYTES')
  rejects(() => linkResources({x:entry}, {x:new Uint16Array(1)}), 'RESOURCE_BYTES')
  const view = new Uint8Array(x)
  for (const key of ['buffer','byteLength','length','constructor']) Object.defineProperty(view, key, {get:unexpected})
  assert.deepEqual(linkResources({x:entry},{x:view}).get('x').bytes, new Uint8Array(x))
})

test('PNG preflight rejects bad CRC, scanlines, extra compressed data, metadata and oversized headers', () => {
  const check = bytes => linkResources({x:descriptor(bytes)}, {x:bytes})
  const broken = png()
  broken[broken.length - 1] ^= 1
  for (const bad of [broken, png({filter:5}), png({compressed:deflateSync(Buffer.alloc(10))}),
    png({compressed:deflateSync(Buffer.alloc(8))}),
    png({compressed:Buffer.concat([deflateSync(Buffer.alloc(9)), Buffer.from([1])])}),
    Buffer.concat([png(),Buffer.from('more')]), ...['acTL','eXIf','iCCP'].map(tag => png({extra:[chunk(tag)]}))]) {
    rejects(() => check(bad), 'IMAGE_FORMAT')
  }
  rejects(() => check(png({width:16385})), 'IMAGE_LIMIT')
  rejects(() => check(png({width:8192,height:4096})), 'IMAGE_LIMIT')
})

test('JPEG preflight checks the full scan, dimensions and JFIF profile', () => {
  const file = fixture('coast.jpg')
  const check = bytes => linkResources({x:descriptor(bytes,'image/jpeg')}, {x:bytes}).get('x')
  const {width,height} = check(file)
  assert.ok(width > 0 && height > 0)
  const jpeg = {...asset(file),mediaType:'image/jpeg',width,height}
  assert.equal(validateImageAsset(jpeg,'/images/x'), file.length)
  const exif = Buffer.from('ffe10008457869660000','hex')
  const frame = file.indexOf(Buffer.from([255,192]))
  assert.ok(frame > 0)
  const progressive = Buffer.from(file)
  progressive[frame+1] = 194
  for (const bad of [file.subarray(0,-1), progressive, Buffer.concat([file.subarray(0,20),exif,file.subarray(20)]),
    Buffer.concat([file.subarray(0,-200),file.subarray(-2)])]) rejects(() => check(bad), 'IMAGE_FORMAT')
})

test('sfnt accepts the project fonts, rejects mismatched flavor, duplicate tags, overlap and invalid offsets', () => {
  const check = (bytes, mediaType = 'font/ttf') => linkResources({x:descriptor(bytes,mediaType)},{x:bytes}).get('x')
  for (const name of ['han','latin','arabic']) assert.equal(check(fixture('fonts/' + name + '.ttf')).kind,'font')
  const file = fixture('fonts/latin.ttf')
  rejects(() => check(file,'font/otf'), 'FONT_FORMAT')
  const duplicate = Buffer.from(file), overlap = Buffer.from(file), outside = Buffer.from(file)
  duplicate.writeUInt32BE(file.readUInt32BE(12),28)
  overlap.writeUInt32BE(file.readUInt32BE(20),36)
  outside.writeUInt32BE(0xfffffffc,20)
  for (const bad of [file.subarray(0,20),duplicate,overlap,outside]) rejects(() => check(bad), 'FONT_FORMAT')
})

test('Paint cannot override image dimensions, checksum, media type or canonical base64', () => {
  const original = asset(png())
  const check = (patch, code, suffix = '') => rejects(
    () => validateImageAsset({...original,...patch},'/assets/x'), code,'/assets/x'+suffix,'paint')
  check({width:9},'IMAGE_DIMENSIONS')
  check({mediaType:'image/svg+xml'},'RESOURCE_KIND','/mediaType')
  check({mediaType:'image/jpeg'},'IMAGE_FORMAT')
  check({sha256:original.sha256.toUpperCase()},'RESOURCE_HASH','/sha256')
  check({base64:original.base64 + '    '},'IMAGE_BASE64','/base64')
  check({uri:'forbidden'},'RESOURCE_SHAPE')
  rejects(() => validateImageAsset({...original,get width(){assert.fail()}},'/assets/x'),
    'RESOURCE_SHAPE','/assets/x','paint')
})
