import { alias, binding, expression, fields, identifier, record } from './core.mjs'
import { fail } from './error.mjs'
import { checkType } from './values.mjs'
import { coefficient, compareValues, sumValues } from './scalars.mjs'

const own = Object.hasOwn
const numeric = type=>type==='int' || own(type,'decimal')
const sortable = type=>numeric(type) || type==='string' || type==='date'
const recordOf = members=>Object.freeze({record:Object.freeze(members)})
const listOf = (list,max)=>Object.freeze({list,max})
const units = value=>typeof value==='string' ? value.length : 0

// Always iterate declarations in a specified order, regardless of JSON member order.
function names(spec,path,max) {
  if (!record(spec)) fail('compile','OBJECT',path)
  const keys = Object.keys(spec).sort()
  if (!keys.length || keys.length>max) fail('compile','VIEW_FIELDS',path)
  for (const name of keys) {
    if (!identifier(name)) fail('compile','VIEW_NAME',path+'/'+name.replaceAll('~','~0').replaceAll('/','~1'))
  }
  return keys
}

function project(spec,scope,path) {
  fields(spec,path,['as','fields'])
  alias(spec.as,scope,path+'/as')
  const keys = names(spec.fields,path+'/fields',32)
  const programs = keys.map(k=>expression(spec.fields[k],scope,path+'/fields/'+k))
  const type = recordOf(Object.fromEntries(keys.map((k,i)=>[k,programs[i].type])))
  return {type,count:keys.length, eval(frame) {
    const row = Object.create(null)
    for (let i=0;i<keys.length;i++) row[keys[i]] = programs[i].eval(frame)
    return row
  }}
}

function order(spec,scope,path) {
  if (!Array.isArray(spec) || spec.length<1 || spec.length>8) fail('compile','VIEW_ORDER',path)
  return spec.map((term,i)=>{
    const at = path+'/'+i
    fields(term,at,['value','direction'])
    if (!['asc','desc'].includes(term.direction)) fail('compile','VIEW_ORDER',at+'/direction')
    const key = expression(term.value,scope,at+'/value')
    if (!sortable(key.type)) fail('compile','VIEW_ORDER_TYPE',at+'/value')
    return { ...key, decimal:own(key.type,'decimal'), sign:term.direction==='asc' ? 1 : -1 }
  })
}

function aggregates(spec,scope,path) {
  return names(spec,path,16).map(name=>{
    const at = path+'/'+name
    if (name==='count') fail('compile','VIEW_NAME',at)
    const term = spec[name]
    fields(term,at,['op','value'])
    if (!['min','max','sum'].includes(term.op)) fail('compile','VIEW_AGGREGATE',at+'/op')
    const value = expression(term.value,scope,at+'/value')
    const sum = term.op==='sum'
    if (!(sum ? numeric : sortable)(value.type)) fail('compile','VIEW_AGGREGATE_TYPE',at+'/value')
    const output = sum ? value.type : Object.freeze({optional:value.type})
    return {name,op:term.op,at,output,...value}
  })
}

function summarize(rows,terms) {
  const total = Object.create(null)
  total.count = rows.length
  for (const [i,term] of terms.entries()) {
    const {name,op,type,at} = term
    if (op==='sum') {
      total[name] = sumValues(type,rows.map(r=>r.args[i]),at)
      continue
    }
    let best = null
    for (const row of rows) {
      const value = row.args[i]
      if (best===null || compareValues(type,value,best)===(op==='max' ? 1 : -1)) best = value
    }
    total[name] = best
  }
  return total
}

// Sort cost is independent of engine implementation, optimizations or presorted input.
function sortCost(count,slots) {
  return count<2 ? 0 : slots*Math.ceil(Math.log2(count))
}

// Values may share source fields, projected rows and previous views. Charge
// their full JSON-tree footprint without actually expanding shared subtrees.
function publish(value,budget,path,sizes) {
  if (value===null || typeof value!=='object') {
    const size = 1+units(value)
    budget.query(size,path)
    return size
  }
  if (sizes.has(value)) {
    const size = sizes.get(value)
    budget.query(size,path)
    return size
  }
  const keys = Array.isArray(value) ? null : Object.keys(value)
  let size = 1+(keys ? keys.reduce((n,key)=>n+key.length,0) : 0)
  budget.query(size,path)
  if (keys) {
    for (const key of keys) size += publish(value[key],budget,path,sizes)
  } else {
    for (const item of value) size += publish(item,budget,path,sizes)
  }
  sizes.set(value,size)
  Object.freeze(value)
  return size
}

function compileView(spec,env,path) {
  fields(spec,path,['as','from','item'],['where','select','orderBy','groupBy','aggregates'])
  if (!identifier(spec.as) || own(env.views.record,spec.as)) fail('compile','VIEW_NAME',path+'/as')
  const from = expression(spec.from,env,path+'/from')
  const map = own(from.type,'map')
  if (!map && !own(from.type,'list')) fail('compile','VIEW_SOURCE',path+'/from')
  const {max} = from.type
  const itemType = map ? recordOf({key:from.type.key,value:from.type.map}) : from.type.list
  alias(spec.item,env,path+'/item')
  const sourceScope = {...env,[spec.item]:itemType}
  const where = own(spec,'where') && binding(spec.where,'bool',sourceScope,path+'/where')
  const select = own(spec,'select') && project(spec.select,sourceScope,path+'/select')
  const rowType = select ? select.type : itemType
  const name = select ? spec.select.as : spec.item
  const scope = select ? {...env,[name]:rowType} : sourceScope
  const keys = own(spec,'orderBy') ? order(spec.orderBy,scope,path+'/orderBy') : []
  const group = own(spec,'groupBy') && expression(spec.groupBy,scope,path+'/groupBy')
  if (group && !['int','string','date'].includes(group.type) && !own(group.type,'id')) {
    fail('compile','VIEW_GROUP_TYPE',path+'/groupBy')
  }
  const terms = own(spec,'aggregates') ? aggregates(spec.aggregates,scope,path+'/aggregates') : []
  const total = recordOf({count:'int',...Object.fromEntries(terms.map(t=>[t.name,t.output]))})
  const rows = listOf(rowType,max)
  const groups = group && listOf(recordOf({key:group.type,rows,total}),max)
  const type = recordOf(groups ? {rows,total,groups} : {rows,total})
  const rowCost = 16 + 4*(select ? select.count : 0) + keys.length + 2*terms.length + (group ? 4 : 0)

  function evaluate(frame,budget) {
    const source = from.eval(frame)
    const mapKeys = map && Object.keys(source)
    const count = map ? mapKeys.length : source.length
    budget.query(count,path+'/from')
    if (map) {
      const chars = mapKeys.reduce((n,k)=>n+k.length,0)
      budget.query(sortCost(count,count+chars),path+'/from')
      mapKeys.sort()
    }
    const input = {...frame,[spec.item]:undefined}
    const output = select ? {...frame,[name]:undefined} : input
    const retained = []
    let sortUnits = 0
    for (let i=0;i<count;i++) {
      try {
        const row = map ? {key:mapKeys[i],value:source[mapKeys[i]]} : source[i]
        input[spec.item] = row
        if (where && !where(input)) continue
        budget.query(rowCost,path)
        const result = select ? select.eval(input) : row
        output[name] = result
        // Normalize amounts once per retained row, outside the sort comparator.
        // Meter the original representation regardless of the internal key.
        const order = keys.map(k=>{
          const value = k.eval(output)
          sortUnits += 1+units(value)
          return k.decimal ? coefficient(value) : value
        })
        const key = group && group.eval(output)
        if (group) budget.query(units(key),path+'/groupBy')
        const args = terms.map(term=>{
          const value = term.eval(output)
          budget.query(units(value)*(group ? 2 : 1),term.at)
          return value
        })
        retained.push({result,order,key,args})
      } catch (error) {
        error.sourceIndex = i
        throw error
      }
    }
    if (keys.length) {
      budget.query(sortCost(retained.length,sortUnits),path+'/orderBy')
      retained.sort((a,b)=>{
        for (let i=0;i<keys.length;i++) {
          const left = a.order[i], right = b.order[i]
          if (left!==right) return left<right ? -keys[i].sign : keys[i].sign
        }
        return 0
      })
    }
    const result = {rows:retained.map(r=>r.result),total:summarize(retained,terms)}
    if (group) {
      const partitions = new Map()
      for (const row of retained) {
        if (!partitions.has(row.key)) {
          budget.query(24+4*terms.length,path+'/groupBy')
          partitions.set(row.key,[])
        }
        partitions.get(row.key).push(row)
      }
      result.groups = []
      for (const [key,items] of partitions) {
        result.groups.push({key,rows:items.map(r=>r.result),total:summarize(items,terms)})
      }
    }
    return result
  }
  return {as:spec.as,type,evaluate,path}
}

export function compileViews(spec=[],env,path='/views') {
  if (!Array.isArray(spec) || spec.length>32) fail('compile','VIEWS',path)
  let type = recordOf({})
  const plans = spec.map((view,i)=>{
    const at = path+'/'+i
    const plan = compileView(view,{...env,views:type},at)
    type = recordOf({...type.record,[plan.as]:plan.type})
    // A synthetic result can exceed the type budget even with a short input schema.
    try { checkType(type,at,'types/0.2') }
    catch (error) {
      if (error.code!=='TYPE_INVALID') throw error
      fail('compile','TYPE_INVALID',at)
    }
    return plan
  })
  return {type, evaluate(frame,budget) {
    // A projection can capture the whole preceding record. Each prefix owns
    // its own object, so even that expression cannot introduce a value cycle.
    const sizes = new WeakMap()
    let views = Object.freeze({})
    for (const plan of plans) {
      const result = plan.evaluate({...frame,views},budget)
      budget.query(plan.as.length,plan.path)
      publish(result,budget,plan.path,sizes)
      views = Object.freeze({...views,[plan.as]:result})
    }
    return views
  }}
}
