import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'

// Engine objects live outside the JavaScript heap, and no finalizer runs before
// a synchronous loop returns. Every kind of call below opens more font bytes in
// total than the 2 GiB engine heap can hold, so each one has to clean up.
const MiB = 1024*1024
const bulk = 31*MiB
const rounds = Math.ceil(2048*MiB/bulk)+4
const han = readFileSync(new URL('../examples/assets/fonts/han.ttf',import.meta.url))
const folio = JSON.parse(readFileSync(new URL('../examples/folio.design.json',import.meta.url)))

// Append one unknown table, last in the directory and in the file.
function pad(font) {
  const count = font.readUInt16BE(4), end = 12+16*count
  const start = Math.ceil((font.length+16)/4)*4
  const file = Buffer.alloc(start+bulk)
  font.copy(file,0,0,end)
  file.writeUInt16BE(count+1,4)
  for (let i=12;i<end;i+=16) file.writeUInt32BE(font.readUInt32BE(i+8)+16,i+8)
  file.write('zzzz',end,'latin1')
  file.writeUInt32BE(start,end+8)
  file.writeUInt32BE(bulk,end+12)
  font.copy(file,end+16,end)
  return file
}
function opener(font,root='string',cel='root') {
  const sha256 = createHash('sha256').update(font).digest('hex')
  const design = {version:'design/0.2',expression:'cel-core/0.1',
    schema:{version:'types/0.1',root},resources:{han:{...folio.resources.han,sha256}},
    outputs:[{id:'out',width:60000,height:60000,layout:{kind:'single'},body:{kind:'story',id:'text',
      writingMode:'vertical-rl',frames:[[0,0,60000,60000]],lineHeight:20000,baseline:10000,align:'start',
      direction:'auto',spans:[{text:{cel},fonts:['han'],language:'zh',size:10000,fill:'#142536'}]}}]}
  return ()=>preparePublication(design,{han:font})
}

test('one synchronous turn can open more font bytes than the engine heap holds',()=>{
  const text = '山，海。', expected = opener(han)().compose(text)
  const open = opener(pad(han)), first = open()
  for (let n=0;n<rounds;n++) {
    const plan = open()
    assert.deepEqual(plan.compose(text),expected)
    assert.throws(()=>plan.compose('∀'),{phase:'layout',code:'VERTICAL_SCRIPT'})
  }
  // Closing the fonts of later plans takes nothing away from an earlier one.
  assert.deepEqual(first.compose(text),expected)
})

test('a font rejected after it was opened leaves nothing behind',()=>{
  const broken = Buffer.from(han)
  for (let i=12;i<12+16*broken.readUInt16BE(4);i+=16) {
    if (broken.toString('latin1',i,i+4)==='vhea') broken.writeUInt16BE(0,broken.readUInt32BE(i+8)+34)
  }
  const open = opener(pad(broken))
  for (let n=0;n<rounds;n++) assert.throws(open,{phase:'link',code:'VERTICAL_METRICS',path:'/resources/han'})
  assert.equal(opener(han)().compose('山').trace[0].lines.length,1)
})

test('reading the input may compose the same plan again',()=>{
  const plan = opener(han,{record:{text:'string'}},'root.text')(), input = {text:'山，海。'}
  const expected = plan.compose(input)
  let nested
  const reading = new Proxy(input,{getOwnPropertyDescriptor(target,key) {
    nested ??= plan.compose(input)
    return Reflect.getOwnPropertyDescriptor(target,key)
  }})
  assert.deepEqual(plan.compose(reading),expected)
  assert.deepEqual(nested,expected)
})
