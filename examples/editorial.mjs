import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeJSON } from 'gen-paint/decode'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'

const names = ['magazine','volume','festival']
const read = file=>readFileSync(new URL(file,import.meta.url))
export function loadExample(name) {
  if (!names.includes(name)) throw new RangeError(name)
  const design = decodeJSON(read(name+'.design.json'))
  const data = decodeJSON(read(name+'.data.json'))
  const files = {song:'fonts/song.ttf',latin:'fonts/latin.ttf',arabic:'fonts/arabic.ttf',coast:'coast.jpg'}
  const bytes = Object.fromEntries(Object.keys(design.resources).map(id=>[id,read('assets/'+files[id])]))
  return {design,data,bytes}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dest = process.argv[2]
  if (dest) mkdirSync(dest,{recursive:true})
  for (const name of names) {
    const {design,data,bytes} = loadExample(name)
    const {paint,facts,trace} = preparePublication(design,bytes).compose(data)
    const pages = encodeSVG(paint)
    const lines = trace.flatMap(t=>t.lines ?? [])
    console.log(JSON.stringify({name,facts,lines:lines.length,justified:lines.filter(l=>l.spacing?.justified).length,
      squeezed:lines.filter(l=>l.spacing?.compressed).length,glyphs:lines.flatMap(l=>l.runs.flatMap(r=>r.glyphs)).length}))
    if (!dest) continue
    const put = (file,v)=>writeFileSync(join(dest,name+'.'+file),v,{flag:'wx'})
    for (const [id,v] of Object.entries({paint,facts,trace})) put(id+'.json',JSON.stringify(v))
    pages.forEach((svg,i)=>put((i+1)+'.svg',svg))
  }
}
