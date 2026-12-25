import { hb } from './vendor/type.mjs'
import { fail } from './error.mjs'

// The bundled HB_TINY supports vertical substitutions and positioning but
// synthesizes advances and origins. Feed the actual sfnt metrics through a
// sub-font so HarfBuzz can still apply GPOS to the substituted glyphs.
export function verticalFont(face,base,id,bytes,own) {
  // Read the validated sfnt directory from the plan's private byte snapshot.
  // referenceTable in the pinned binding retains a WASM blob for every lookup.
  const file = Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const table = tag => {
    for (let i=12;i<12+16*file.readUInt16BE(4);i+=16) {
      if (file.toString('latin1',i,i+4)!==tag) continue
      const start = file.readUInt32BE(i+8), size = file.readUInt32BE(i+12)
      return new DataView(file.buffer,file.byteOffset+start,size)
    }
  }
  const header = table('vhea')
  if (!header || !face.getTableFeatureTags('GSUB').some(t=>t==='vert' || t==='vrt2')) return
  const bad = ()=>fail('link','VERTICAL_METRICS','/resources/'+id)
  const metrics = table('vmtx'), maxp = table('maxp')
  if (!metrics || header.byteLength<36 || !maxp || maxp.byteLength<6) bad()
  const count = header.getUint16(34), total = maxp.getUint16(4)
  if (!count || count>total || metrics.byteLength<2*(count+total)) bad()
  const origins = new Map()
  const vorg = table('VORG')
  if (vorg) {
    if (vorg.byteLength<8 || vorg.getUint32(0)!==0x00010000 ||
        vorg.byteLength<8+4*vorg.getUint16(6)) bad()
    let prev = -1
    for (let i=0;i<vorg.getUint16(6);i++) {
      const gid = vorg.getUint16(8+4*i)
      if (gid<=prev || gid>=total) bad()
      origins.set(gid,vorg.getInt16(10+4*i))
      prev = gid
    }
  }
  const funcs = own(new hb.FontFuncs())
  funcs.setGlyphVAdvanceFunc((_,gid)=>gid<total ? -metrics.getUint16(4*Math.min(count-1,gid)) : 0)
  funcs.setGlyphVOriginFunc((_,gid)=>{
    if (gid>=total) return
    const top = metrics.getInt16(gid<count ? 4*gid+2 : 2*(gid+count))
    const v = vorg ? origins.get(gid) ?? vorg.getInt16(4) : (base.glyphExtents(gid)?.yBearing ?? 0)+top
    return [Math.trunc(base.glyphHAdvance(gid)/2),v]
  })
  const font = own(base.subFont())
  font.setFuncs(funcs)
  return font
}
