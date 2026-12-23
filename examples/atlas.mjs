import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'
import { decodeJSON } from 'gen-paint/decode'

const read = path=>readFileSync(new URL(path,import.meta.url))
export function loadAtlas() {
  const design = decodeJSON(read('atlas.design.json'))
  const data = decodeJSON(read('atlas.data.json'))
  const bytes = {han:read('assets/fonts/han.ttf'),latin:read('assets/fonts/latin.ttf')}
  return {design,data,bytes}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {design,data,bytes}=loadAtlas()
  const plan = preparePublication(design,bytes)
  const result = plan.compose(data)
  const pages = encodeSVG(result.paint)
  const dir = process.argv[2]
  console.log(JSON.stringify({bindings:plan.bindingPaths.length,facts:result.facts,
    samples:result.trace.filter(t=>t.node==='wave').length}))
  if (dir) {
    mkdirSync(dir,{recursive:true})
    const put = (file,v)=>writeFileSync(join(dir,'atlas.'+file),v,{flag:'wx'})
    for (const [name,value] of Object.entries(result)) put(name+'.json',JSON.stringify(value))
    pages.forEach((svg,i)=>put((i+1)+'.svg',svg))
  }
}
