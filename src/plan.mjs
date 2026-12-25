import { fail } from './error.mjs'
import { pathBounds } from './path.mjs'
import { checkType, checkData, meter } from './values.mjs'
import { compileViews } from './views.mjs'
import { dynamic as profile, fields, snapshot } from './core.mjs'
import { compileOutput } from './layout.mjs'
import { validatePaint } from './paint.mjs'


function order(outputs) {
  const byId = new Map(), active = new Set(), done = new Set(), result = []
  for (const out of outputs) {
    if (byId.has(out.id)) fail('compile','OUTPUT_ID',out.path + '/id')
    byId.set(out.id,out)
  }
  function visit(out) {
    if (done.has(out)) return
    if (active.has(out)) fail('compile','LAYOUT_CYCLE',out.path + '/after')
    active.add(out)
    for (const key of out.after) {
      if (!byId.has(key)) fail('compile','FACT_UNKNOWN',out.path + '/after',key)
      visit(byId.get(key))
    }
    active.delete(out)
    done.add(out)
    result.push(out)
  }
  outputs.forEach(visit)
  return result
}

function limits(publication,editorial) {
  const assets = Object.create(null), outlines = Object.create(null), keys = new Map()
  let imageBytes = 32*1024*1024
  let queries = 10000000, cells = 50000
  let commands = 200000, measurements = editorial ? 2000000 : 500000, slots = 50000
  let work = 100000, ops = publication ? 50000 : 200000, pages = 512
  return {
    assets, outlines,
    addAsset(id, asset) {
      if (!Object.hasOwn(assets,id)) {
        const { mediaType, sha256, width, height, bytes } = asset
        if ((imageBytes-=bytes.length)<0) fail('layout','RESOURCE_LIMIT','/resources/'+id)
        assets[id] = { mediaType, sha256, width, height, base64:Buffer.from(bytes).toString('base64') }
      }
    },
    addOutline(key, make, path) {
      if (!keys.has(key)) {
        const value = make()
        this.commands(value.length, path)
        keys.set(key,value.length ? { serial:keys.size, value, bounds:pathBounds({commands:value}) } : null)
      }
      return keys.get(key)
    },
    publishOutline(shape) {
      if (!shape.id) {
        shape.id = 'g'+this.outlineCount++
        outlines[shape.id] = shape.value
      }
      return shape.id
    },
    outlineCount:0,
    commands(n, path) { if ((commands -= n) < 0) fail('layout','PATH_LIMIT',path) },
    shape(n, path) { if ((measurements -= n) < 0) fail('layout','SHAPE_LIMIT',path) },
    line(path) { if (--slots < 0) fail('layout','LINE_LIMIT',path) },
    meter: { remaining:10000000, sizes:new WeakMap() },
    cells(n, path) { if ((cells-=n)<0) fail('layout','CELL_LIMIT',path) },
    query(n, path) { if ((queries -= n) < 0) fail('evaluate','QUERY_LIMIT',path) },
    take(n, path) { if ((work -= n) < 0) fail('evaluate','INSTANCE_LIMIT',path) },
    ops(n) { if ((ops -= n) < 0) fail('layout','OP_LIMIT','/outputs') },
    pages(n) { if ((pages -= n) < 0) fail('layout','PAGE_LIMIT','/outputs') },
  }
}

export function createPlan(source, publication) {
  const doc = snapshot(source, 'compile')
  const containers = !!publication && doc?.version==='design/0.7'
  const graphics = containers || !!publication && doc?.version==='design/0.6'
  const query = graphics || (!!publication && doc?.version==='design/0.5')
  const dynamic = query || (!!publication && doc?.version==='design/0.4')
  const editorial = dynamic || (!!publication && doc?.version==='design/0.3')
  fields(doc, '', publication ? ['version','expression','schema','outputs','resources'] : ['version','expression','schema','outputs'],query ? ['components','views'] : editorial ? ['components'] : [])
  fields(doc.schema, '/schema', ['version','root'])
  const supported = publication ? ['design/0.2','design/0.3','design/0.4','design/0.5','design/0.6','design/0.7'] : ['design/0.1']
  if (!supported.includes(doc.version)) fail('compile','UNSUPPORTED_VERSION','/version')
  if (doc.expression!==(query ? 'cel-core/0.3' : dynamic ? 'cel-core/0.2' : 'cel-core/0.1')) fail('compile','UNSUPPORTED_VERSION','/expression')
  if (doc.schema.version!==(query ? 'types/0.2' : 'types/0.1')) fail('compile','UNSUPPORTED_VERSION','/schema/version')
  const root = doc.schema.root
  checkType(root, '/schema/root',doc.schema.version)
  if (!Array.isArray(doc.outputs) || !doc.outputs.length || doc.outputs.length > 64) {
    fail('compile','OUTPUTS','/outputs')
  }
  const ids = new Set()
  const bindings = dynamic ? Object.assign(new Map(),{version:doc.expression,containers}) : null
  const views = query && compileViews(doc.views===undefined ? [] : doc.views,{root,[profile]:bindings},'/views')
  function inputs(input) {
    const data = snapshot(input,'data')
    checkData(root,data,'',doc.schema.version)
    const budget = limits(publication,editorial)
    const dataset = views && views.evaluate({root:data,[meter]:budget.meter},budget)
    return {data,budget,dataset}
  }
  const extras = publication?.(doc.resources,editorial,doc.components,ids,bindings,graphics)
  const outputs = doc.outputs.map((out,i) => compileOutput(out, root, '/outputs/' + i, ids, extras,views?.type))
  const schedule = order(outputs)
  return Object.freeze({
    ...(bindings && {
      bindingPaths:Object.freeze([...bindings.keys()].sort()),
      // Never expose compiler-owned types, expressions, frames or input values.
      describeBinding(path) {
        const description = bindings.get(path)
        return description && structuredClone(description)
      },
    }),
    ...(query && {evaluateViews(input={}) { return inputs(input).dataset }}),
    compose(input = {}) {
      const {data,budget,dataset} = inputs(input)
      const facts = new Map(), results = new Map()
      const produce = () => {
        for (const out of schedule) {
          const result = out.produce(data, facts, budget,dataset)
          results.set(out.id,result)
          facts.set(out.id,result.summary)
        }
      }
      // Only reading the input can run the caller's code, and it may compose
      // this plan again. Open the fonts after that.
      if (extras) extras.withFonts(produce)
      else produce()
      const pages = [], trace = []
      for (const {id} of outputs) {
        const result = results.get(id)
        for (const row of result.trace) trace.push(row)
        pages.push(...result.pages)
      }
      if (budget.prune) {
        const assets = new Set(), shapes = new Set()
        function collect(ops) {
          for (const op of ops) {
            if (op.asset) assets.add(op.asset)
            if (op.ref) shapes.add(op.ref)
            if (op.ops) collect(op.ops)
          }
        }
        for (const page of pages) collect(page.ops)
        for (const id of Object.keys(budget.outlines)) if (!shapes.has(id)) delete budget.outlines[id]
        for (const id of Object.keys(budget.assets)) if (!assets.has(id)) delete budget.assets[id]
      }
      const paint = publication
        ? { version:'paint/0.2', assets:budget.assets, outlines:budget.outlines, pages }
        : { version:'paint/0.1', pages }
      validatePaint(paint)
      return { paint, facts:Object.fromEntries(outputs.map(o => [o.id, facts.get(o.id)])), trace }
    },
  })
}

