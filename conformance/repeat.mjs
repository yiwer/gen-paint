// Diagnostic only. Process RSS is not a portable acceptance threshold. The
// loop never yields, so memory that waits for a finalizer would keep growing.
import { preparePublication } from 'gen-paint/publish'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const read = name=>readFileSync(new URL('../examples/'+name,import.meta.url))
const doc = JSON.parse(read('folio.design.json'))
const data = JSON.parse(read('folio.data.json'))
const bytes = { han:read('assets/fonts/han.ttf'), latin:read('assets/fonts/latin.ttf'),
  arabic:read('assets/fonts/arabic.ttf'), coast:read('assets/coast.jpg') }
const results = []
for (let plans=1;plans<=200;plans++) {
  const {paint} = preparePublication(doc,bytes).compose(data)
  assert.equal(Object.keys(paint.outlines).length,363)
  assert.equal(paint.pages.length,3)
  if (plans%20) continue
  const {rss,external,heapUsed} = process.memoryUsage()
  results.push({plans,rss,external,heapUsed})
}
console.log(JSON.stringify({node:process.version,unit:'bytes',results},null,2))
