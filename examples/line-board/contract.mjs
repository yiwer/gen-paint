// Panel-specific input profile. SDK types supply wire shape and nominal ID domains.
const rules={
  widthUm:{minimum:156000,maximum:234000},heightUm:{minimum:736000,maximum:1104000},
  visits:{minItems:2},number:{minimum:100,maximum:999},seq:{minimum:1},
  sheet:{minimum:1,maximum:99},sheets:{minimum:1,maximum:99},
  fareYuan:{minimum:0,maximum:99},hotline:{pattern:'^[0-9]{5}$'},
  first:{pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]$'},
  last:{pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]$'},
  name:{maxLength:15},road:{maxLength:15},area:{maxLength:12},facing:{maxLength:2}
}
function translate(t,key=''){
  const bounds=rules[key]??{}
  if(t==='int')return {type:'integer',minimum:-Number.MAX_SAFE_INTEGER,maximum:Number.MAX_SAFE_INTEGER,...bounds}
  if(t==='bool')return {type:'boolean'}
  if(t==='string'||t.id)return {type:'string',minLength:1,...(t.id?{maxLength:128,title:t.id}:{}),...bounds}
  if(t.list)return {type:'array',items:translate(t.list),maxItems:t.max,...bounds}
  if(t.map)return {type:'object',propertyNames:translate(t.key),additionalProperties:translate(t.map),maxProperties:t.max}
  return {type:'object',additionalProperties:false,required:Object.keys(t.record),
    properties:Object.fromEntries(Object.entries(t.record).map(([k,v])=>[k,translate(v,k)]))}
}
export const profile=root=>({$schema:'https://json-schema.org/draft/2020-12/schema',title:'Line board / M-series',...translate(root)})
function requireValue(ok,path,detail){
  if(!ok)throw Object.assign(new Error(path+' '+detail),{path,code:'BOARD_INPUT'})
}
function check(spec,value,path){
  const fail=msg=>requireValue(false,path,msg)
  if(spec.type==='object'){
    if(!value||typeof value!=='object'||Array.isArray(value))fail('object expected')
    const keys=Object.keys(value)
    if(spec.properties){
      for(const k of spec.required) requireValue(Object.hasOwn(value,k),path+'/'+k,'required')
      for(const k of keys)requireValue(Object.hasOwn(spec.properties,k),path+'/'+k,'unknown')
    }else if(keys.length>spec.maxProperties)fail('too many items')
    for(const k of keys){
      const at=path+'/'+k.replaceAll('~','~0').replaceAll('/','~1')
      if(spec.propertyNames)check(spec.propertyNames,k,at)
      check(spec.properties?spec.properties[k]:spec.additionalProperties,value[k],at)
    }
  }else if(spec.type==='array'){
    if(!Array.isArray(value)||value.length<spec.minItems||value.length>spec.maxItems)fail('expected 2..36 visits')
    value.forEach((v,i)=>check(spec.items,v,path+'/'+i))
  }else if(spec.type==='integer'){
    if(!Number.isSafeInteger(value)||value<spec.minimum||value>spec.maximum)fail('integer out of range')
  }else if(spec.type==='string'){
    if(typeof value!=='string'||!value.trim()||value.length>(spec.maxLength??128)||/[\u0000-\u001f]/u.test(value)||
        (spec.pattern&&!new RegExp(spec.pattern).test(value)))fail('invalid text')
  }else if(typeof value!=='boolean')fail('boolean expected')
}
export function validate(spec,data){
  check(spec,data,'')
  const {network:{lines,patterns,stops},operations:{byPattern},installation:i}=data
  requireValue(i.sheet<=i.sheets,'/installation/sheet','exceeds sheets')
  requireValue(Object.hasOwn(patterns,i.patternId),'/installation/patternId','unknown pattern')
  for(const key of Object.keys(byPattern))requireValue(Object.hasOwn(patterns,key),'/operations/byPattern','orphan service')
  for(const [key,p] of Object.entries(patterns)){
    const path='/network/patterns/'+key.replaceAll('~','~0').replaceAll('/','~1')
    requireValue(Object.hasOwn(lines,p.lineId),path+'/lineId','unknown line')
    requireValue(Object.hasOwn(byPattern,key),path,'service missing')
    const ids=new Set(),seqs=new Set()
    for(const [index,v] of p.visits.entries()){
      const at=path+'/visits/'+index
      requireValue(!ids.has(v.id),at+'/id','duplicate visit')
      requireValue(!seqs.has(v.seq),at+'/seq','ambiguous order')
      ids.add(v.id);seqs.add(v.seq)
      requireValue(Object.hasOwn(stops,v.stopId),at+'/stopId','unknown stop')
      const s=stops[v.stopId]
      requireValue([...s.name+s.road].length<=16,at+'/stopId','label exceeds 18 characters')
    }
    if(key===i.patternId)requireValue(ids.has(i.visitId),'/installation/visitId','visit outside selected pattern')
  }
}
