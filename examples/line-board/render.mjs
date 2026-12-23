import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {preparePublication} from 'gen-paint/publish'
import {decodeJSON} from 'gen-paint/decode'
import {validate} from './contract.mjs'
import {encodeSVG} from 'gen-paint/paint'

const read=path=>readFileSync(new URL(path,import.meta.url))
const input=decodeJSON(read('input.schema.json'))
const design=decodeJSON(read('board.design.json'))
const fonts=Object.fromEntries(Object.entries(design.resources).map(([key,f])=>[key,read(f.uri)]))
export const plan=preparePublication(design,fonts)
export const fixture=name=>decodeJSON(read(name+'.data.json'))
export function render(data){
  validate(input,data)
  const result=plan.compose(data)
  return {...result,svg:encodeSVG(result.paint)[0]}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir=process.argv[2]??'out'
  mkdirSync(dir,{recursive:true})
  const [source,width,height]=process.argv.slice(3)
  if((width===undefined)!==(height===undefined))throw new Error('Supply both widthUm and heightUm')
  for(const name of source?['custom']:['reference','demo']){
    const data=source?decodeJSON(readFileSync(source)):fixture(name)
    if(width!==undefined)data.format={widthUm:Number(width),heightUm:Number(height)}
    const {svg,...result}=render(data)
    writeFileSync(join(dir,name+'.svg'),svg)
    for(const [key,item] of Object.entries({...result,views:plan.evaluateViews(data)}))
      writeFileSync(join(dir,name+'.'+key+'.json'),JSON.stringify(item))
    console.log(name,result.facts,result.trace.length)
    if(name==='demo')for(const w of [156,195,234]) for(const h of [736,920,1104]){
      data.format={widthUm:w*1000,heightUm:h*1000}
      writeFileSync(join(dir,'demo-'+w+'x'+h+'.svg'),render(data).svg)
    }
  }
}
