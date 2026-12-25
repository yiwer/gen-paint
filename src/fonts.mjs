import { hb } from './vendor/type.mjs'
import { verticalFont } from './vertical.mjs'
import { fail } from './error.mjs'

// Engine fonts live outside the JavaScript heap, and finalizers never run while
// a synchronous loop does. A plan keeps the bytes only. Each call opens its
// fonts and closes them before it returns, which costs one copy of the files.
export function fontBook(assets) {
  const book = new Map()
  for (const [id,{kind,bytes}] of assets) if (kind==='font') book.set(id,{id,bytes})
  // Report an unusable font before any data arrives.
  withFonts(book,()=>{})
  return book
}

export function withFonts(book,work) {
  const owned = []
  const own = object=>(owned.push(object),object)
  try {
    for (const record of book.values()) open(record,own)
    return work()
  } finally {
    while (owned.length) hb.release(owned.pop())
    for (const record of book.values()) record.font = record.vertical = undefined
  }
}

function open(record,own) {
  const {id,bytes} = record
  const face = own(new hb.Face(own(new hb.Blob(bytes.buffer)),0))
  const font = own(new hb.Font(face))
  if (!face.upem) fail('link','FONT_FORMAT','/resources/'+id)
  Object.assign(record,{font,upem:face.upem,vertical:verticalFont(face,font,id,bytes,own)})
}
