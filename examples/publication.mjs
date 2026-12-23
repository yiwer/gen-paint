// This fixture uses four explicitly allowed files. Never resolve untrusted URIs against the host filesystem.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'
import { decodeJSON } from 'gen-paint/decode'

const read = file => readFileSync(new URL(file,import.meta.url))
const source = decodeJSON(read('folio.design.json'))
const data = decodeJSON(read('folio.data.json'))
const bytes = {han:read('assets/fonts/han.ttf'),latin:read('assets/fonts/latin.ttf'),
  arabic:read('assets/fonts/arabic.ttf'),coast:read('assets/coast.jpg')}
const plan = preparePublication(source,bytes)
const result = plan.compose(data)
const pages = encodeSVG(result.paint)
console.log({pages:pages.length, outlines:Object.keys(result.paint.outlines).length,
  images:Object.keys(result.paint.assets).length, lines:result.trace.reduce((n,row)=>n+(row.lines?.length??0),0)})
if (process.argv[2]) {
  const dest = process.argv[2]
  mkdirSync(dest,{recursive:true})
  const put = (name,value)=>writeFileSync(join(dest,'folio.'+name),value,{flag:'wx'})
  for (const [key,value] of Object.entries(result)) put(key+'.json',JSON.stringify(value))
  pages.forEach((svg,i)=>put((i+1)+'.svg',svg))
}
