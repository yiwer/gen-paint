import type { Fill, Paint, PaintDocument } from 'gen-paint/paint'
export * from 'gen-paint/paint'

export type DesignPhase = 'decode' | 'compile' | 'link' | 'data' | 'evaluate' | 'layout' | 'paint'
export class DesignError extends Error {
  constructor(phase: DesignPhase, code: string, path: string, detail?: string)
  name: 'DesignError'
  phase: DesignPhase
  code: string
  path: string
  detail: string
  instance?: Instance
  /** Zero-based row before filtering, when the failure can be attributed to a source item. */
  sourceIndex?: number
}

export type IdType = { id: string }
export type ValueType =
  | 'string' | 'int' | 'bool' | IdType
  | { record: Record<string, ValueType> }
  | { list: ValueType; max: number }
  | { map: ValueType; key: 'string' | IdType; max: number }

/** Exact decimal coefficients have a nominal unit and a fixed number of fractional digits. */
export type DecimalType = { decimal: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; unit: string }
type RequiredQueryType =
  | 'string' | 'int' | 'bool' | 'date' | IdType | DecimalType
  | { record: Record<string, QueryValueType> }
  | { list: QueryValueType; max: number }
  | { map: QueryValueType; key: 'string' | IdType; max: number }
/** Optional fields are required keys with nullable values. Direct optional nesting is invalid. */
export type QueryValueType = RequiredQueryType | { optional: RequiredQueryType }
export interface QuerySchema<T extends QueryValueType = QueryValueType> {
  version: 'types/0.2'
  root: T
}

/** Self-contained contract in a Design. prepare() captures a private immutable copy. */
export interface StaticSchema<T extends ValueType = ValueType> {
  version: 'types/0.1'
  root: T
}

/** An editable definition already in exchange form needs no separate conversion. */
export type Schema<T extends ValueType = ValueType> = StaticSchema<T>

export type InputValue = string | number | boolean | readonly InputValue[] | { [name: string]: InputValue }
export type QueryInputValue =
  | string | number | boolean | null
  | readonly QueryInputValue[] | { readonly [name: string]: QueryInputValue }

/** A literal schema infers the input shape. Range, membership and size checks run at composition. */
export type Input<T extends QueryValueType = ValueType> =
  QueryValueType extends T ? QueryInputValue :
  [T, ValueType] extends [ValueType, T] ? InputValue :
  T extends 'int' ? number :
  T extends 'bool' ? boolean :
  T extends 'string' | 'date' | IdType | DecimalType ? string :
  T extends { optional: infer Inner extends RequiredQueryType } ? Input<Inner> | null :
  T extends { list: infer Item extends QueryValueType } ? readonly Input<Item>[] :
  T extends { map: infer Item extends QueryValueType } ? Record<string, Input<Item>> :
  T extends { record: infer Fields extends Record<string, QueryValueType> }
    ? keyof Fields extends never ? Record<string, never> : { [K in keyof Fields]: Input<Fields[K]> }
    : never

export type QueryInput<T extends QueryValueType = QueryValueType> = Input<T>

export type Expression = { cel: string }
export type Binding<T> = T | Expression
export interface Repeat {
  list: string
  as: string
  key: string
  where?: never
  meta?: never
}

export interface NodeBase {
  id: string
  when?: Binding<boolean>
}
interface Shape extends NodeBase {
  fill: Binding<Fill>
}
export type DesignNode<Extra = never> =
  | Extra
  | (Shape & { kind: 'rect'; x: Binding<number>; y: Binding<number>; width: Binding<number>; height: Binding<number> })
  | (Shape & { kind: 'circle'; cx: Binding<number>; cy: Binding<number>; r: Binding<number> })
  | (Shape & { kind: 'label'; x: Binding<number>; y: Binding<number>; unit: Binding<number>; text: Binding<string> })
  | (NodeBase & { kind: 'group'; opacity?: Binding<number>; children: readonly DesignNode<Extra>[] })
  | (NodeBase & {
      kind: 'repeat'
      repeat: Repeat
      layout: { axis: 'x' | 'y'; step: number; kind?: never }
      body: DesignNode<Extra>
      empty?: never
    })

export interface GridLayout {
  kind: 'grid'
  columns: number
  rows: number
  /** Pad to a multiple of this many pages (1–32). */
  pageMultiple?: number
  padding: readonly [left: number, top: number, right: number, bottom: number]
  gap: readonly [dx: number, dy: number]
}
export interface WindowsLayout {
  kind: 'windows'
  windows: readonly (readonly [x: number, y: number, width: number, height: number])[]
}
export type Output<Id extends string = string, Extra = never> = {
  id: Id
  after?: readonly string[]
  width: Binding<number>
  height: Binding<number>
  background?: DesignNode<Extra>
  body: DesignNode<Extra>
  empty?: never
} & (
  | { layout: GridLayout; repeat: Repeat }
  | { layout: { kind: 'single' } | WindowsLayout; repeat?: never }
)

export interface Design<T extends ValueType = ValueType, Id extends string = string> {
  version: 'design/0.1'
  resources?: never
  components?: never
  views?: never
  expression: 'cel-core/0.1'
  schema: StaticSchema<T>
  outputs: readonly Output<Id>[]
}

export interface OutputFacts {
  width: number
  height: number
  pages: number
  contentPages: number
}
export interface Instance<Id extends string = string> {
  output: Id
  /** Zero-based within the output, or null for a shared pre-window canvas. */
  page: number | null
  node: string
  keys: readonly string[]
  /** Enclosing use node IDs, outermost first. */
  instances?: readonly string[]
}
/** Logical text offsets are UTF-16 indices into the concatenated spans, end exclusive. */
export interface TraceGlyph {
  id: number
  start: number
  end: number
  x: number
  y: number
  advance: number
  /** Index in the containing operation array, or null for a glyph with no ink. */
  op: number | null
}
export interface TraceRun {
  span: number
  font: string
  start: number
  end: number
  x: number
  y: number
  advance: number
  level: number
  orientation?: 'sideways' | 'combine'
  glyphs: readonly TraceGlyph[]
}
export interface TraceLine {
  start: number
  end: number
  /** May include trailing spaces or a paragraph break omitted from the painted range. */
  consumedTo: number
  direction: 'ltr' | 'rtl' | 'ttb'
  inset: number
  advance: number
  used: number
  spacing?: { natural: number; compressed: number; stretched: number; justified: boolean }
  runs: readonly TraceRun[]
  frame: number
  interval: readonly [x: number, y: number, width: number, height: number]
  baseline: number
}
export interface TraceEntry<Id extends string = string> extends Instance<Id> {
  visible: boolean
  box?: { width: number; height: number }
  slice?: readonly [start: number, end: number]
  /** Row fragments use a zero-based index within the logical row. */
  fragment?: { index: number; first: boolean; last: boolean }
  /** Present on evaluated story nodes. */
  lines?: readonly TraceLine[]
  inline?: { natural:number; scale:number; textBox:readonly [number,number,number,number]; occupied:readonly [number,number,number,number] }
  vectorBox?: readonly [number,number,number,number]
  imageBox?: readonly [x:number,y:number,width:number,height:number]
  /** Logical UTF-16 range of each original span, including empty spans. */
  spanRanges?: readonly (readonly [start: number, end: number])[]
  origin: readonly [x: number, y: number]
  /** Follow groups through ops[index].ops, then take [from,to). */
  paintRange: { groups: readonly number[]; from: number; to: number }
}
export interface Composition<Id extends string = string, Result extends PaintDocument = Paint> {
  paint: Result
  facts: Record<Id, OutputFacts>
  trace: TraceEntry<Id>[]
}

// An omitted input defaults to the empty object, which must satisfy the root type.
type Args<T extends ValueType> = {} extends Input<T> ? [input?: Input<T>] : [input: Input<T>]
export interface Prepared<T extends ValueType = ValueType, Id extends string = string, Result extends PaintDocument = Paint> {
  readonly compose: (...args: Args<T>) => Composition<Id, Result>
}
export function prepare<const T extends ValueType, const Id extends string>(source: Design<T, Id>): Prepared<T, Id>
export function render<const T extends ValueType>(source: Design<T>, ...args: Args<NoInfer<T>>): string[]
