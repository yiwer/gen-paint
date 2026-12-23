import {
  DesignError, encodeSVG, encodeSVGRange, prepare, render,
  type Composition, type Design, type DesignNode, type Input, type Output, type Paint,
  type Schema, type StaticSchema, type TraceEntry,
} from 'gen-paint'
import {
  encodeSVG as encodePages, validatePaint, type PaintOp, type PublicationOp, type PublicationPaint,
} from 'gen-paint/paint'
import {
  preparePublication, type PublicationDesign, type PublicationNode, type PublicationComposition,
  type PreparedPublication, type ResourceDescriptor,
  type EditorialDesign, type EditorialNode, type EditorialOutput, type ConstraintAxis,
  type DynamicDesign, type DynamicRepeat, type DynamicNode, type DynamicOutput, type DynamicRepeatLayout,
  type DynamicStoryNode, type DynamicPathNode, type LetNode,
  type DecimalType, type QuerySchema, type QueryDesign, type QueryInput, type QueryValueType,
  type ContainerDesign, type Track, type GraphicDesign, type GraphicNode, type InlineNode, type VectorNode, type PatternNode,
  type QueryOutput, type QueryView, type QueryViewResult, type PreparedQuery,
  type MeasuredStory, type StreamCell, type StreamRow, type StreamSection, type QueryNode, type ContentRepeatNode,
} from 'gen-paint/publish'

const paper = {
  id: 'paper', kind: 'rect', x: 0, y: 0,
  width: { cel: 'box.width' }, height: { cel: 'box.height' },
  fill: { kind: 'linear', x1: 0, x2: 100, from: '#aabbcc', to: '#445566' },
} as const satisfies DesignNode

const poster = {
  version: 'design/0.1', expression: 'cel-core/0.1',
  schema: { version: 'types/0.1', root: { record: {} } },
  outputs: [{ id: 'poster', width: 100, height: 100, layout: { kind: 'single' }, body: paper }],
} as const satisfies Design

const pages: string[] = render(poster)
const composed: Composition<'poster'> = prepare(poster).compose()
const paint: Paint = composed.paint
const svg: string[] = encodePages(paint)

const schema = {
  version: 'types/0.1',
  root: { record: {
    items: { list: { record: { id: { id: 'Item' }, visible: 'bool', amounts: { list: 'int', max: 5 } } }, max: 100 },
    titles: { map: 'string', key: { id: 'Item' }, max: 100 },
  } },
} as const satisfies Schema

const published: StaticSchema<typeof schema.root> = schema
// @ts-expect-error A different version is outside the closed input profile.
const unsupported: StaticSchema = { ...published, version: 'types/1.0' }

const grid = {
  id: 'cards', width: 200, height: 100, background: paper,
  layout: { kind: 'grid', columns: 2, rows: 1, padding: [1, 1, 1, 1], gap: [3, 0], pageMultiple: 2 },
  repeat: { list: 'root.items', as: 'item', key: 'item.id' },
  body: {
    id: 'card', kind: 'group', when: { cel: 'item.visible' }, opacity: 500,
    children: [
      { id: 'dot', kind: 'circle', cx: 3, cy: 4, r: 2, fill: '#001122' },
      { id: 'title', kind: 'label', x: 8, y: 0, unit: 1, text: { cel: 'root.titles[item.id]' }, fill: '#112233' },
    ],
  },
} as const satisfies Output

const catalog = {
  ...poster, schema,
  outputs: [grid, {
    id: 'panels', after: ['cards'], width: { cel: 'facts.cards.width' }, height: 50,
    layout: { kind: 'windows', windows: [[0, 0, 75, 50], [100, 0, 75, 50]] },
    body: {
      id: 'copies', kind: 'repeat', repeat: grid.repeat, layout: { axis: 'x', step: 10 },
      body: { id: 'mark', kind: 'circle', cx: 2, cy: 2, r: 2, fill: '#334455' },
    },
  }],
} as const satisfies Design
const data: Input<typeof schema.root> = {
  items: [{ id: 'one', visible: true, amounts: [5] }], titles: { one: 'ONE' },
}
const plan = prepare(catalog)
const result = plan.compose(data)
const count: number = result.facts.cards.contentPages
const rows: TraceEntry<'cards' | 'panels'>[] = result.trace
const page: number | null = rows[0].page
const origin: readonly [number, number] = rows[0].origin
const keys: readonly string[] = rows[0].keys
const output: string[] = render(catalog, data)

const op: PaintOp = {
  op: 'clip', x: -1, y: 0, width: 10, height: 10,
  ops: [{ op: 'layer', opacity: 500, ops: [{ op: 'circle', cx: 2, cy: 3, r: 1, fill: '#123456' }] }],
}
const decoded: unknown = { version: 'paint/0.1', pages: [{ width: 10, height: 10, ops: [op] }] }
validatePaint(decoded)
const encoded: string[] = encodeSVG(decoded)
const firstPage: string[] = encodeSVGRange(decoded, 0, 1)
// @ts-expect-error An end index is required for a bounded export.
encodeSVGRange(decoded, 0)
const error: Error = new DesignError('layout', 'OVERFLOW', '/outputs/0/body')
if (error instanceof DesignError) {
  const info: string[] = [error.phase, error.path, error.code, error.detail]
  const node: string | undefined = error.instance?.node
}

if (count !== 1 || result.facts.cards.pages !== 2 || output.length !== 4 || pages.length !== svg.length) {
  throw new Error('Unexpected page counts')
}

// Compile-only failures. If a declaration becomes too permissive, tsc reports an unused directive.
function rejectInvalidCalls() {
  // @ts-expect-error Unsupported design version.
  prepare({ ...poster, version: 'design/0.2' })
  // @ts-expect-error Grid layout requires a repetition source.
  const missingRepeat: Output = { ...poster.outputs[0], layout: grid.layout }
  // @ts-expect-error A single page cannot declare a grid repetition source.
  const extraRepeat: Output = { ...poster.outputs[0], repeat: grid.repeat }
  // @ts-expect-error Map keys are strings or nominal IDs.
  const wrongKey: Schema = { version: 'types/0.1', root: { map: 'bool', key: 'int', max: 10 } }
  // @ts-expect-error Required schema fields cannot be supplied by the default empty record.
  plan.compose()
  // @ts-expect-error Map values must follow the inferred schema.
  plan.compose({ items: [], titles: { one: false } })
  // @ts-expect-error A nested list of integers cannot contain a string.
  render(catalog, { items: [{ id: 'one', visible: true, amounts: ['5'] }], titles: {} })
  // @ts-expect-error Static templates have no data fields.
  render(poster, { title: 'unused' })
  // @ts-expect-error The source declares no such output.
  result.facts.unknown
  // @ts-expect-error Unresolved expressions are forbidden in Paint.
  const dynamic: PaintOp = { op: 'circle', cx: 0, cy: 0, r: 1, fill: { cel: 'root.ink' } }
  // @ts-expect-error A design is not a resolved paint document.
  encodePages(poster)
  // @ts-expect-error No such error phase.
  new DesignError('other', 'OVERFLOW', '')
}

// Compile-only integration. Real digests and corresponding bytes are host inputs.
function publicationTypes(font: Uint8Array, photo: Uint8Array, digest: string, replay: unknown) {
  const path = {
    id: 'rule', kind: 'path', x: { cel: 'box.width / 2' }, y: 4,
    commands: [['M', 0, 0], ['L', 4, 4], ['Q', 5, 3, 8, 6], ['C', 8, 8, 6, 8, 0, 4], ['Z']],
    fillRule: 'evenodd', fill: 'none', stroke: { color: '#123456', width: 2, join: 'round', cap: 'square' },
  } as const satisfies PublicationNode
  const story = {
    kind: 'story', id: 'copy', frames: [[0, 0, 80, 100], [80, 0, 80, 100]], exclusions: [[0, 0, 20, 20]],
    lineHeight: 10, baseline: 8, direction: 'auto', align: 'start',
    spans: [{ text: { cel: 'root.titles[item.id]' }, fonts: ['face'], language: 'zh-Hans', size: 6, fill: '#112233' }],
  } as const satisfies PublicationNode
  const source = {
    ...catalog, version: 'design/0.2',
    resources: {
      face: { kind: 'font', mediaType: 'font/otf', uri: 'local/font.otf', sha256: digest },
      art: { kind: 'image', mediaType: 'image/png', uri: 'local/art.png', sha256: digest },
    },
    outputs: [{
      ...grid, id: 'front', body: {
        kind: 'group', id: 'layers', children: [
          { kind: 'image', id: 'hero', asset: 'art', fit: 'cover', x: 0, y: 0, width: 20, height: 20 },
          story, path, { ...paper, id: 'panel' },
        ],
      },
    }],
  } as const satisfies PublicationDesign
  const linked = preparePublication(source, { face: font, art: photo })
  const checked: PreparedPublication<typeof schema.root, 'front'> = linked
  const issue = linked.compose(data)
  const composition: PublicationComposition<'front'> = issue
  const print: PublicationPaint = issue.paint
  const pageCount: number = issue.facts.front.pages
  const placed: readonly PublicationOp[] = print.pages[0].ops
  const row = issue.trace[0].lines?.[0]
  const spanBounds: readonly [number, number] | undefined = issue.trace[0].spanRanges?.[0]
  const glyph = row?.runs[0].glyphs[0]
  const lineOriginY: number | undefined = row?.runs[0].y
  const opIndex: number | null | undefined = glyph?.op
  const direction: 'rtl' | 'ltr' | 'ttb' | undefined = row?.direction
  const encoded: string[] = encodePages(print)
  const error: DesignError = new DesignError('link', 'RESOURCE_HASH', '/resources/art/sha256')
  validatePaint(replay)
  if (replay.version === 'paint/0.2') {
    const bytes: string = replay.assets.art.base64
    const ops: readonly PublicationOp[] = replay.pages[0].ops
  }
  const empty = preparePublication({ ...poster, version: 'design/0.2', resources: {} }).compose()
  const nested: PublicationOp = { op: 'layer', opacity: 900, ops: [
    { op: 'outline', ref: 'g0', x: -50, y: 10, fill: '#000000' },
    { op: 'image', asset: 'art', x: 1, y: 2, width: 16, height: 16 },
    { op: 'path', commands: path.commands, fillRule: 'nonzero', fill: '#AAFFFF' },
  ] }

  // @ts-expect-error Only the publication entry can link a design/0.2 document.
  prepare(source)
  // @ts-expect-error A design/0.1 document cannot be linked as a publication.
  preparePublication(poster)
  // @ts-expect-error Even the empty design/0.2 manifest is explicit.
  preparePublication({ ...poster, version: 'design/0.2' })
  // @ts-expect-error A 0.1 group cannot contain a story.
  const invalidGroup: DesignNode = { id: 'group', kind: 'group', children: [story] }
  // @ts-expect-error Resource kind and media type must agree.
  const mixed: ResourceDescriptor = { ...source.resources.face, mediaType: 'image/jpeg' }
  // @ts-expect-error Resource values are bytes, not locators.
  preparePublication(source, { face: 'font.otf' })
  // @ts-expect-error This input schema requires its root record.
  linked.compose()
  // @ts-expect-error The Map's string values survive publication plan inference.
  linked.compose({ items: [], titles: { one: 42 } })
  // @ts-expect-error Publication facts preserve the output ID.
  issue.facts.unknown
  // @ts-expect-error A line frame is a literal tuple of four coordinates.
  const badFrame: PublicationNode = { ...story, frames: [[0, 0, 100]] }
  // @ts-expect-error No automatic resizing expression can depend on the line itself.
  const badStory: PublicationNode = { ...story, lineHeight: { cel: 'box.height' } }
  // @ts-expect-error A paint/0.1 layer cannot contain a publication image.
  const legacy: PaintOp = nested
  // @ts-expect-error An unresolved source expression cannot supply an outline color.
  const unbound: PublicationOp = { op: 'outline', ref: 'g1', x: 10, y: 2, fill: { cel: 'root.ink' } }
  // @ts-expect-error A quadratic segment must provide a control point and an end point.
  const short: PublicationNode = { ...path, commands: [['M', 0, 0], ['Q', 1, 2]] }
  // @ts-expect-error A path with no fill needs a stroke.
  const invisible: PublicationOp = { op: 'path', commands: path.commands, fill: 'none', fillRule: 'evenodd' }
  // @ts-expect-error The 0.2 decoder requires both resource tables.
  encodeSVG({ version: 'paint/0.2', pages: paint.pages, assets: {} })
  // @ts-expect-error Rewriting a publication's version does not produce 0.1-compatible Paint.
  encodeSVG({ ...print, version: 'paint/0.1' })
}

// 0.3 changes the authoring contract. Replaying the result still requires only paint/0.2.
function editorialTypes(face: Uint8Array, digest: string, failure: DesignError) {
  const story = {
    kind: 'story', id: 'copy', writingMode: 'vertical-rl', direction: 'auto', frames: 'box',
    align: 'justify', punctuation: 'compress', lineHeight: 20, baseline: 15,
    spans: [
      { text: '26', fonts: ['face'], language: 'zh', orientation: 'combine', size: 12, fill: '#112233' },
      { text: { cel: 'root.title' }, fonts: ['face'], language: 'en', orientation: 'sideways', size: 10, fill: '#000000' },
    ],
  } as const satisfies EditorialNode
  const background = {
    kind: 'constraints', id: 'frame', children: [{
      horizontal: { start: 1, end: 1 }, vertical: { end: 1, size: 8 },
      body: { id: 'band', kind: 'use', component: 'Rule', args: { ink: { cel: 'root.ink' } } },
    }, {
      horizontal: { start: 1, size: { cel: 'box.width / 2' } }, vertical: { after: 'band', start: 0, end: 0 },
      body: { id: 'line', kind: 'use', component: 'Rule', args: { ink: '#ABCD55' } },
    }],
  } as const satisfies EditorialNode
  const book = {
    id: 'book', width: 240, height: 120, body: story, background,
    layout: { kind: 'flow', firstFrames: [[10, 10, 220, 80]], evenFrames: [[10, 5, 200, 100]],
      orphans: 2, widows: 2, maxPages: 24, pageMultiple: 4 },
  } as const satisfies EditorialOutput
  const source = {
    version: 'design/0.3', expression: 'cel-core/0.1',
    schema: { version: 'types/0.1', root: { record: { ink: 'string', title: 'string' } } },
    resources: { face: { kind: 'font', mediaType: 'font/ttf', uri: 'local.ttf', sha256: digest } },
    components: { Rule: { params: { ink: 'string' }, body: { ...paper, fill: { cel: 'props.ink' } } } },
    outputs: [book],
  } as const satisfies EditorialDesign
  const linked = preparePublication(source, { face })
  const issue = linked.compose({ title: 'ISSUE', ink: '#00AACC' })
  const pages: number = issue.facts.book.pages
  const version: 'paint/0.2' = issue.paint.version
  const entry = issue.trace[0]
  const stack: readonly string[] | undefined = entry.instances ?? failure.instance?.instances
  const extent: number | undefined = entry.box?.width
  const range: readonly [number, number] | undefined = entry.slice
  const justified: boolean | undefined = entry.lines?.[0].spacing?.justified
  const mode: 'combine' | 'sideways' | undefined = entry.lines?.[0].runs[0].orientation
  const withoutComponents = preparePublication({ ...poster, version: 'design/0.3', resources: {} }).compose()

  // @ts-expect-error Editorial input inference survives the version union.
  linked.compose({ title: false, ink: '#000000' })
  // @ts-expect-error A flow output's literal ID is preserved.
  issue.facts.unknown
  // @ts-expect-error Flow requires an unconditional story as its body.
  const hidden: EditorialOutput = { ...book, body: { ...story, when: true } }
  // @ts-expect-error Components are allowed in flow backgrounds but not as flow bodies.
  const badBody: EditorialOutput = { ...book, body: background }
  // @ts-expect-error A flow cannot also be a repeated grid.
  const repeating: EditorialOutput = { ...book, repeat: grid.repeat }
  // @ts-expect-error These text options do not belong to design/0.2.
  const oldCopy: PublicationNode = story
  // @ts-expect-error Switching versions cannot add components to the 0.2 profile.
  preparePublication({ ...poster, version: 'design/0.2', resources: {}, components: source.components })
  // @ts-expect-error A component argument must be a scalar or expression.
  const illegal: EditorialNode = { id: 'p', kind: 'use', component: 'Rule', args: { ink: ['blue'] } }
  // @ts-expect-error Vertical orientation is invalid on horizontal spans.
  const horizontal: EditorialNode = { ...story, writingMode: 'horizontal-tb' }
  // @ts-expect-error The axis would be overdetermined.
  const over: ConstraintAxis = { start: 1, end: 1, size: 5 }
  // @ts-expect-error An after reference requires a starting offset.
  const noStart: ConstraintAxis = { after: 'icon', end: 1, size: 5 }
}

function dynamicTypes(failure: DesignError) {
  const sourceRow: number | undefined = failure.sourceIndex
  const selection = {
    list: { cel: 'root.items' }, as: 'item', key: { cel: 'item.id' },
    meta: 'row', where: { cel: 'item.visible && size(item.amounts) > 0' },
  } as const satisfies DynamicRepeat
  const tint = {
    ...paper, id: 'tint',
    fill: {
      kind: 'linear', x1: { cel: '0' }, x2: { cel: 'box.width' },
      from: { cel: "row.first ? '#112233' : '#445566'" }, to: { cel: "'#332211'" },
    },
  } as const satisfies DynamicNode
  const bars = {
    id: 'bars', kind: 'repeat',
    repeat: { list: { cel: 'props.amounts' }, as: 'n', key: { cel: 'string(n)' }, meta: 'bar' },
    layout: { kind: 'stack', axis: 'x', gap: { cel: '1' }, size: { cel: 'n' } },
    body: { ...paper, id: 'bar', fill: { cel: "bar.last ? '#223344' : '#88AAEE'" } },
    empty: { ...paper, id: 'emptyBars', fill: '#AA1144' },
  } as const satisfies DynamicNode
  const body = {
    id: 'values', kind: 'let',
    bindings: [{ as: 'counts', value: { cel: 'item.amounts' } }, { as: 'total', value: { cel: 'size(counts)' } }],
    body: {
      kind: 'group', id: 'panel', children: [
        tint, { id: 'series', kind: 'use', component: 'Bars', args: { amounts: { cel: 'counts' } } },
      ],
    },
  } as const satisfies LetNode
  const cards = {
    ...grid, repeat: selection, empty: { ...paper, id: 'emptyPage', fill: '#445566' }, body,
    layout: {
      ...grid.layout, columns: { cel: '2' }, rows: { cel: '1' },
      padding: [{ cel: '3' }, 2, 3, 2], gap: [4, { cel: '5' }],
    },
  } as const satisfies DynamicOutput
  const source = {
    schema, version: 'design/0.4', expression: 'cel-core/0.2', resources: {},
    components: { Bars: { params: { amounts: schema.root.record.items.list.record.amounts }, body: bars } },
    outputs: [cards],
  } as const satisfies DynamicDesign
  const plan = preparePublication(source)
  const binding = plan.describeBinding(plan.bindingPaths[0])
  if (binding) {
    const sourceText: string = binding.source
    const fields: string[] = Object.keys(binding.scope)
  }
  // @ts-expect-error Static information is read-only on the plan.
  plan.bindingPaths.push('/body')
  const result: PublicationComposition<'cards'> = plan.compose(data)
  const alternate: DynamicNode = { ...bars, layout: { kind: 'grid', columns: { cel: '2' }, gap: [1, { cel: '0' }] } }
  const translated: DynamicNode = { ...bars, layout: { kind: 'offset', axis: 'y', step: { cel: '10' } } }
  const flowStory = {
    id: 'text', kind: 'story', frames: 'box', lineHeight: { cel: '12' }, baseline: { cel: '9' },
    direction: 'auto', align: 'justify', writingMode: 'vertical-rl',
    spans: [{ text: '16', size: { cel: '7' }, fill: '#222222', fonts: ['face'], language: 'en', orientation: 'combine' }],
    figures: [{ image: { id: 'art', kind: 'image', asset: 'photo', fit: 'contain', x: 1, y: 1, width: 8, height: 8 },
      gutter: [0, 0, { cel: '2' }, 0] }],
  } as const satisfies DynamicStoryNode
  const flow: DynamicOutput = { ...poster.outputs[0], layout: { kind: 'flow' }, body: flowStory }
  const stroke = {
    id: 'rule', kind: 'path', x: 0, y: 0, commands: [['M', 0, 0], ['L', 5, 5]],
    fillRule: 'nonzero', fill: 'none',
    stroke: { color: { cel: "'#008877'" }, width: { cel: '1' }, cap: 'round', join: 'bevel' },
  } as const satisfies DynamicPathNode

  // @ts-expect-error The compiler selects the CEL profile from the complete document pair.
  preparePublication({ ...source, expression: 'cel-core/0.1' })
  // @ts-expect-error 0.4 preserves input type inference.
  plan.compose({ items: [], titles: { one: 0 } })
  // @ts-expect-error A raw expression string cannot replace a 0.4 expression object.
  const raw: DynamicRepeat = grid.repeat
  // @ts-expect-error Pre-0.4 descriptors reject metadata even when the new field arrived via spread.
  const oldSelection: EditorialOutput = { ...grid, repeat: { ...grid.repeat, meta: 'row' } }
  const offset = { kind: 'offset', axis: 'x', step: 1 } as const satisfies DynamicRepeatLayout
  // @ts-expect-error The pre-0.4 offset layout has no kind tag.
  const oldOffset: EditorialNode = { ...catalog.outputs[1].body, layout: offset }
  // @ts-expect-error Nested grids derive their row count.
  const rows: DynamicRepeatLayout = { kind: 'grid', columns: 2, gap: [1, 1], rows: 1 }
  // @ts-expect-error Stack selection uses the item extent, offset uses a step.
  const step: DynamicRepeatLayout = { kind: 'stack', axis: 'x', step: 1 }
  // @ts-expect-error An empty node has no meaning on an output without a repetition source.
  const extra: DynamicOutput = { ...poster.outputs[0], empty: paper }
  // @ts-expect-error A paginated grid still requires a repetition source.
  const missing: DynamicOutput = { ...poster.outputs[0], layout: cards.layout }
  // @ts-expect-error A flow requires an unconditional story.
  const hidden: DynamicOutput = { ...flow, body: { ...flowStory, when: true } }
  // @ts-expect-error Horizontal spans may not specify vertical orientation.
  const turned: DynamicNode = { ...flowStory, writingMode: 'horizontal-tb' }
  // @ts-expect-error Bindings cannot replace literal path command coordinates.
  const moved: DynamicPathNode = { ...stroke, commands: [['M', 0, 0], ['L', 1, { cel: '5' }]] }
  // @ts-expect-error A path with no fill requires a visible stroke.
  const invisible: DynamicPathNode = { ...stroke, stroke: undefined }
  // @ts-expect-error Composite arguments must be supplied through a typed expression.
  const listArg: DynamicNode = { id: 'bad', kind: 'use', component: 'Bars', args: { amounts: [1, 2] } }
  // @ts-expect-error A binding block must declare at least one value.
  const none: LetNode = { ...body, bindings: [] }
  // @ts-expect-error 0.3 gradient leaves remain literal.
  const oldFill: EditorialNode = tint
  // @ts-expect-error 0.3 stroke leaves remain literal.
  const oldPath: EditorialNode = stroke
  // @ts-expect-error Dynamic sizing is isolated to 0.4.
  const oldStory: EditorialNode = flowStory
  // @ts-expect-error A 0.4 plan cannot evaluate named views.
  plan.evaluateViews(data)
}

function queryTypes() {
  const money = { decimal: 2, unit: 'CNY' } as const satisfies DecimalType
  const line = { record: {
    sku: { id: 'Sku' }, shop: { id: 'Shop' }, day: 'date',
    price: money, units: 'int', note: { optional: 'string' },
  } } as const satisfies QueryValueType
  const schema = {
    version: 'types/0.2', root: { record: { orders: { list: line, max: 500 } } },
  } as const satisfies QuerySchema
  const invoice = {
    sku: 'a', shop: 's', day: '2026-05-29', price: '1.20', units: 3, note: null,
  } satisfies QueryInput<typeof line>
  const data: Input<typeof schema.root> = { orders: [invoice] }
  const detail = {
    as: 'sales', from: { cel: 'root.orders' }, item: 'order',
    where: { cel: 'order.units > 0' },
    select: { as: 'sale', fields: {
      amount: { cel: 'order.price * order.units' }, sku: { cel: 'order.sku' },
      day: { cel: 'order.day' }, shop: { cel: 'order.shop' },
    } },
    orderBy: [{ value: { cel: 'sale.day' }, direction: 'asc' }], groupBy: { cel: 'sale.shop' },
    aggregates: { gross: { op: 'sum', value: { cel: 'sale.amount' } } },
  } as const satisfies QueryView
  const cell = {
    width: { fr: 1 }, height: { cel: '16' }, body: { ...paper, fill: '#BBCCDD' },
  } as const satisfies StreamCell
  const row = { kind: 'row', id: 'entry', minHeight: 10, cells: [cell] } as const satisfies StreamRow
  const section = {
    id: 'byShop', kind: 'section',
    repeat: { list: { cel: 'shop.rows' }, as: 'sale', key: { cel: 'sale.sku' } }, body: row,
    header: { ...row, id: 'head', cells: [{ ...cell, body: { ...cell.body, id: 'band' } }] },
  } as const satisfies StreamSection
  const sheet = {
    id: 'report', width: 150, height: 200,
    repeat: { list: { cel: 'views.sales.groups' }, as: 'shop', key: { cel: 'shop.key' } },
    layout: { kind: 'stream', padding: [1, 1, 1, 1], gap: { cel: '2' }, pageMultiple: 2 },
    body: section,
  } as const satisfies QueryOutput
  const source = {
    version: 'design/0.5', expression: 'cel-core/0.3', views: [detail], schema, resources: {},
    outputs: [sheet],
  } as const satisfies QueryDesign
  const plan = preparePublication(source)
  const typed: PreparedQuery<typeof schema.root, 'report'> = plan
  const sales: QueryViewResult = typed.evaluateViews(data).sales
  const groupCount: number | undefined = sales.groups?.[0].total.count
  const scope: Record<string, QueryValueType> | undefined = plan.describeBinding(plan.bindingPaths[0])?.scope
  const result: PublicationComposition<'report'> = plan.compose(data)
  const first: boolean | undefined = result.trace[0].fragment?.first
  const text = {
    id: 'description', kind: 'story', frames: 'box', lineHeight: 9, baseline: 6,
    direction: 'auto', align: 'start',
    spans: [{ text: { cel: 'string(sale.amount)' }, fonts: ['latin'], size: 4, language: 'en', fill: '#123456' }],
  } as const satisfies MeasuredStory
  const auto = { width: 50, height: 'auto', body: text } as const satisfies StreamCell
  const splitRow = { ...row, split: 'lines', cells: [auto] } as const satisfies StreamRow
  const nested: StreamSection = { ...section, body: { ...section, body: splitRow } }
  const stack = {
    kind: 'repeat', id: 'stack', when: true,
    repeat: { list: { cel: 'views.sales.rows' }, as: 'sale', key: { cel: 'sale.sku' } },
    layout: { kind: 'stack', axis: 'y', size: 'content', gap: { cel: '2' } },
    body: row, empty: { ...paper, id: 'blank', fill: '#888888' },
  } as const satisfies ContentRepeatNode
  const stackGroup = { kind: 'group', id: 'bundle', children: [stack] } as const satisfies QueryNode
  const summary = {
    id: 'summary', width: 100, height: 100, layout: { kind: 'single' }, body: stackGroup,
  } as const satisfies QueryOutput
  const stacks: StreamCell[] = [{ ...cell, body: stack }, { ...cell, height: 'fill', body: stackGroup }]
  const componentStack: QueryDesign = {
    ...source, outputs: [{ ...summary, body: { id: 'ref', kind: 'use', component: 'List', args: { rows: { cel: 'root.orders' } } } }],
    components: { List: { params: { rows: { list: line, max: 500 } }, body: {
      ...stack, repeat: { ...stack.repeat, list: { cel: 'props.rows' } },
    } } },
  }

  // @ts-expect-error Prices are canonical decimal strings, not JSON numbers.
  plan.compose({ orders: [{ ...invoice, price: 1.20 }] })
  // @ts-expect-error An optional value may be null but its key must be present.
  plan.evaluateViews({ orders: [{ sku: 'a', shop: 's', day: '2026-05-29', price: '1.20', units: 3 }] })
  // @ts-expect-error A civil date does not accept a timestamp object.
  plan.evaluateViews({ orders: [{ ...invoice, day: new Date(0) }] })
  // @ts-expect-error A nonempty input root is mandatory.
  plan.evaluateViews()
  // @ts-expect-error Decimal scale cannot exceed nine.
  const precision: QueryValueType = { decimal: 10, unit: 'CNY' }
  // @ts-expect-error A nominal decimal unit is required.
  const unitless: QueryValueType = { decimal: 2 }
  // @ts-expect-error Directly nested optional declarations are invalid.
  const nestedNull: QueryValueType = { optional: { optional: money } }
  // @ts-expect-error The original type profile cannot express decimals.
  const oldPrice: StaticSchema = { version: 'types/0.1', root: money }
  // @ts-expect-error The query profile requires cel-core/0.3.
  preparePublication({ ...source, expression: 'cel-core/0.2' })
  // @ts-expect-error The old type profile is not selected by the new design.
  preparePublication({ ...source, schema: poster.schema })
  // @ts-expect-error The built-in count aggregate cannot be replaced.
  const count: QueryView = { ...detail, aggregates: { count: detail.aggregates.gross } }
  // @ts-expect-error A sort specification must provide a key.
  const unsorted: QueryView = { ...detail, orderBy: [] }
  // @ts-expect-error A stream must declare its iteration source.
  const missing: QueryOutput = { ...sheet, repeat: undefined }
  // @ts-expect-error A section is not a paintable design node.
  const component: DynamicNode = section
  // @ts-expect-error Rows cannot replace ordinary nodes directly.
  const single: QueryOutput = { ...poster.outputs[0], body: row }
  // @ts-expect-error A row has at least one cell.
  const empty: StreamRow = { ...row, cells: [] }
  // @ts-expect-error A stream row cannot be conditionally hidden.
  const hidden: StreamRow = { ...row, when: true }
  // @ts-expect-error Continuation headers cannot be split.
  const heading: StreamSection = { ...section, header: splitRow }
  // @ts-expect-error A line-split row cannot contain fixed-height cells.
  const mixed: StreamRow = { ...splitRow, cells: [auto, cell] }
  // @ts-expect-error An auto cell cannot measure a rectangle.
  const autoRect: StreamCell = { ...cell, height: 'auto' }
  // @ts-expect-error Auto cells forbid arbitrary story frames.
  const fixed: StreamCell = { ...auto, body: { ...text, frames: [[0, 0, 50, 20]] } }
  // @ts-expect-error A measured story cannot depend on a figure.
  const graphics: MeasuredStory = { ...text, figures: [] }
  // @ts-expect-error A measured story must be horizontal.
  const vertical: MeasuredStory = { ...text, writingMode: 'vertical-rl' }
  // @ts-expect-error Content measurement only operates along the vertical axis.
  const horizontal: QueryNode = { ...stack, layout: { ...stack.layout, axis: 'x' } }
  // @ts-expect-error A content stack never splits a row.
  const fragmented: QueryNode = { ...stack, body: splitRow }
  // @ts-expect-error A section requires a stream.
  const grouped: QueryNode = { ...stack, body: section }
  // @ts-expect-error The content stack body is a row, not an arbitrary node.
  const unmeasured: QueryNode = { ...stack, body: paper }
  // @ts-expect-error An empty stack receives a normal node.
  const fallback: QueryNode = { ...stack, empty: row }
  // @ts-expect-error Other stack modes still take ordinary nodes.
  const regular: QueryNode = { ...stack, layout: { kind: 'stack', axis: 'y', size: 16 } }
  // @ts-expect-error Auto cells must be stories, even with a content-sized child.
  const recurse: StreamCell = { ...auto, body: stack }
  // @ts-expect-error The 0.4 node grammar stays closed through nested groups.
  const legacy: DynamicNode = stackGroup
}

{
  const star: VectorNode = {kind:'vector',id:'mark',viewBox:[-2,-2,4,4],fit:'contain',
    layers:[{commands:[['M',0,0],['L',1,0],['L',1,1],['Z']],fill:'#123456',fillRule:'evenodd'}]}
  const row: InlineNode = {kind:'inline',id:'copy',align:'center',direction:'auto',baseline:5200,
    spans:[{text:'Hi',language:'en',fonts:['latin'],fill:'#123456',size:4700}],
    after:{body:star,width:2000,height:2000,gap:200,when:{cel:'root.flag'}}}
  const motif: PatternNode = {kind:'pattern',id:'print',rows:2,columns:3,tileWidth:12000,tileHeight:8000,body:row}
  const design: GraphicDesign<{record:{flag:'bool'}}> = {version:'design/0.6',expression:'cel-core/0.3',
    schema:{version:'types/0.2',root:{record:{flag:'bool'}}},resources:{},
    outputs:[{id:'out',width:42000,height:18000,layout:{kind:'single'},body:motif}]}
  const graphics = preparePublication(design)
  graphics.compose({flag:true}).trace.forEach(t=>t.inline?.textBox[2])
  // @ts-expect-error The prepared plan still checks the data shape.
  graphics.compose({flag:'true'})
  // @ts-expect-error Coordinate frames must have four literal entries.
  const bad: GraphicNode = {...star,viewBox:[10,10]}
  // @ts-expect-error Attachment width and height are required.
  const follow: GraphicNode = {...row,after:{body:star,width:1}}
  // @ts-expect-error The older grammar excludes pattern nodes.
  const unsupported: QueryNode = motif
  // @ts-expect-error An inline cannot request paragraph justification.
  const justify: InlineNode = {...row,align:'justify'}
}

function containerTypes(){
  const body = {kind:'use',id:'card',component:'Card',args:{item:{fields:{title:{cel:'p.title'}}}}} as const
  const design: ContainerDesign<{record:{title:'string'}}> = {
    version:'design/0.7',expression:'cel-core/0.3',resources:{},
    schema:{version:'types/0.2',root:{record:{title:'string'}}},
    outputs:[{id:'page',width:100,height:100,layout:{kind:'single'},
      body:{kind:'scope',id:'item',value:{cel:'root'},as:'p',body:{
        kind:'tracks',axis:'y',id:'items',children:[{fr:1,min:20,body}]}}}]
  }
  preparePublication(design).compose({title:'title'})
  // @ts-expect-error a fixed track cannot also grow
  const invalid: Track = {size:10,fr:1,body}
}
