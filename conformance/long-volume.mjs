// Amplify actual typeset material to exercise continuity and bounded SVG export.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { loadExample } from '../examples/editorial.mjs'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG, encodeSVGRange } from 'gen-paint/paint'

const {design,data,bytes}=loadExample('volume')
const inside=design.outputs.find(o=>o.id==='inside')
inside.layout.maxPages=256
data.partOne=data.partOne.repeat(148)
const source=inside.body.spans.map(s=>typeof s.text==='string' ? s.text : data[s.text.cel.slice(5)]).join('')
assert.equal(source.length,34265)
const plan=preparePublication(design,bytes)
const {paint,facts,trace}=plan.compose(data)
let offset=0, pages=0
for(const entry of trace) {
  if(!entry.slice) continue
  assert.equal(entry.page,pages++)
  assert.equal(entry.slice[0],offset)
  for(const line of entry.lines) {
    assert.equal(line.start,offset)
    assert.ok(line.consumedTo>=line.end && line.end>=offset)
    offset=line.consumedTo
  }
  assert.equal(entry.slice[1],offset)
}
assert.equal(offset,source.length)
assert.equal(pages,189)
assert.equal(pages,facts.inside.contentPages)
assert.equal(facts.inside.pages,Math.ceil(pages/4)*4)
assert.equal(paint.pages.length,facts.inside.pages+1)
assert.equal(facts.cover.width,240000+80*facts.inside.pages)
assert.throws(()=>encodeSVG(paint),{phase:'paint',code:'SVG_LIMIT'})
function render(batch) {
  const hash=createHash('sha256')
  let svgBytes=0
  for(let start=0;start<paint.pages.length;start+=batch) {
    const end=Math.min(start+batch,paint.pages.length)
    const images=encodeSVGRange(paint,start,end)
    assert.equal(images.length,end-start)
    for(const svg of images) {
      const size=Buffer.byteLength(svg)
      hash.update(String(size)+'\0').update(svg)
      svgBytes+=size
    }
  }
  return {svgBytes,sha256:hash.digest('hex')}
}
const encoded=render(32)
assert.deepEqual(render(47),encoded)
console.log(JSON.stringify({sourceUnits:offset,facts,pages:paint.pages.length,fullExport:'SVG_LIMIT',
  batches:[32,47],...encoded},null,2))
