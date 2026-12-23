// Run inside or outside the package. Optionally write each page and the replayable Paint files.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepare, encodeSVG } from 'gen-paint'
import { decodeJSON } from 'gen-paint/decode'

const destination = process.argv[2]
if (destination) mkdirSync(destination, { recursive: true })
for (const name of ['book','mural','tickets']) {
  const read = kind => decodeJSON(readFileSync(new URL('./' + name + '.' + kind + '.json', import.meta.url)))
  const result = prepare(read('design')).compose(read('data'))
  const pages = encodeSVG(result.paint)
  console.log(JSON.stringify({name, facts:result.facts, pageCount:pages.length, occurrences:result.trace.length}))
  if (destination) {
    const put = (file, text) => writeFileSync(join(destination, name + '.' + file), text, { flag:'wx' })
    put('paint.json', JSON.stringify(result.paint))
    put('facts.json', JSON.stringify(result.facts))
    put('trace.json', JSON.stringify(result.trace))
    pages.forEach((page, i) => put((i+1) + '.svg', page))
  }
}
