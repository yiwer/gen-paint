// Diagnostic only. GC and process RSS are not portable acceptance thresholds.
import { preparePublication } from 'gen-paint/publish'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { setImmediate } from 'node:timers/promises'
const read = name=>readFileSync(new URL('../examples/'+name,import.meta.url))
const doc = JSON.parse(read('folio.design.json'))
const data = JSON.parse(read('folio.data.json'))
const bytes = { han:read('assets/fonts/han.ttf'), latin:read('assets/fonts/latin.ttf'),
  arabic:read('assets/fonts/arabic.ttf'), coast:read('assets/coast.jpg') }
if (!global.gc) throw new Error('node --expose-gc conformance/repeat.mjs')
const results = []
function batch() {
  for (let i=0;i<20;i++) {
    const plan = preparePublication(doc,bytes)
    const {paint} = plan.compose(data)
    assert.equal(Object.keys(paint.outlines).length,363)
    assert.equal(paint.pages.length,3)
  }
}
for (let batchNumber=1;batchNumber<=10;batchNumber++) {
  batch()
  for (let i=0;i<3;i++) { global.gc(); await setImmediate() }
  const {rss,external,heapUsed} = process.memoryUsage()
  results.push({plans:batchNumber*20,rss,external,heapUsed})
}
console.log(JSON.stringify({node:process.version,unit:'bytes',gc:'three collection requests between batches',results},null,2))
