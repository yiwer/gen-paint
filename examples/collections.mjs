import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'
import { decodeJSON } from 'gen-paint/decode'

const read = path=>readFileSync(new URL(path,import.meta.url))
const names = ['catalog','report']
export function loadCollection(name) {
  if (!names.includes(name)) throw new RangeError(name)
  const design = decodeJSON(read(name+'.design.json'))
  const data = decodeJSON(read(name+'.data.json'))
  const bytes = {han:read('assets/fonts/han.ttf'),latin:read('assets/fonts/latin.ttf')}
  return {design,data,bytes}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  for (const name of process.argv[3] ? [process.argv[3]] : names) {
    const {design,data,bytes}=loadCollection(name)
    const plan = preparePublication(design,bytes)
    const result = plan.compose(data)
    const pages = encodeSVG(result.paint)
    // Diagnostic export only. Normal compose already computes each view once.
    const views = plan.evaluateViews(data)
    const totals = Object.fromEntries(Object.entries(views).map(([k,v])=>[k,v.total]))
    console.log(JSON.stringify({name,totals,facts:result.facts,bindings:plan.bindingPaths.length}))
    if (dir) {
      mkdirSync(dir,{recursive:true})
      const put = (file,v)=>writeFileSync(join(dir,name+'.'+file),v,{flag:'wx'})
      for (const [key,value] of Object.entries({...result,views})) put(key+'.json',JSON.stringify(value))
      pages.forEach((svg,i)=>put((i+1)+'.svg',svg))
    }
  }
}
