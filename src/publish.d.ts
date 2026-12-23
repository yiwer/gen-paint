import type {
  Binding, Composition, DesignNode, Expression, GridLayout, NodeBase, Output, Prepared, StaticSchema, ValueType, WindowsLayout,
  QueryInput, QueryInputValue, QuerySchema, QueryValueType,
} from 'gen-paint'
import type { Color, ImageMediaType, PathCommand, PathStroke, PathStyle, PublicationPaint } from 'gen-paint/paint'
export type { DecimalType, QueryInput, QueryInputValue, QuerySchema, QueryValueType } from 'gen-paint'

export type ResourceDescriptor = {
  /** Host locator only. The SDK consumes bytes supplied separately by resource ID. */
  uri: string
  sha256: string
} & (
  | { kind: 'image'; mediaType: ImageMediaType }
  | { kind: 'font'; mediaType: 'font/ttf' | 'font/otf' }
)

export type PathNode = NodeBase & PathStyle<Expression> & {
  kind: 'path'
  x: Binding<number>
  y: Binding<number>
}

export interface ImageNode extends NodeBase {
  kind: 'image'
  asset: Binding<string>
  fit: 'cover' | 'contain' | 'stretch'
  x: Binding<number>
  y: Binding<number>
  width: Binding<number>
  height: Binding<number>
}

export interface TextSpan {
  orientation?: never
  text: Binding<string>
  /** Ordered resource IDs. The first font covering a whole grapheme is selected. */
  fonts: readonly string[]
  language: string
  size: number
  fill: Binding<Color>
}

export type TextFrame = readonly [x: number, y: number, width: number, height: number]
export interface StoryNode extends NodeBase {
  punctuation?: never
  kind: 'story'
  writingMode?: 'horizontal-tb' | 'vertical-rl'
  frames: readonly TextFrame[]
  exclusions?: readonly TextFrame[]
  figures?: readonly { image:ImageNode; gutter:readonly [left:number,top:number,right:number,bottom:number] }[]
  lineHeight: number
  /** Baseline offset from the top of each line band. */
  baseline: number
  direction: 'ltr' | 'rtl' | 'auto'
  align: 'start' | 'center' | 'end'
  spans: readonly TextSpan[]
}

type PublicationLeaf = PathNode | ImageNode | StoryNode
export type PublicationNode = DesignNode<PublicationLeaf>
export type PublicationOutput<Id extends string = string> = Output<Id, PublicationLeaf>
export interface PublicationDesign<T extends ValueType = ValueType, Id extends string = string> {
  version: 'design/0.2'
  components?: never
  views?: never
  expression: 'cel-core/0.1'
  schema: StaticSchema<T>
  resources: Readonly<Record<string, ResourceDescriptor>>
  outputs: readonly PublicationOutput<Id>[]
}

export type EditorialTextSpan = Omit<TextSpan, 'orientation'> & {
  orientation?: 'upright' | 'sideways' | 'combine'
}
export type EditorialStoryNode = Omit<StoryNode, 'frames' | 'align' | 'spans' | 'writingMode' | 'direction' | 'punctuation'> & {
  frames: readonly TextFrame[] | 'box'
  align: StoryNode['align'] | 'justify'
  punctuation?: 'normal' | 'compress'
} & (
  | { writingMode: 'vertical-rl'; direction: 'auto'; spans: readonly EditorialTextSpan[] }
  | { writingMode?: 'horizontal-tb'; direction: StoryNode['direction']; spans: readonly TextSpan[] }
)

export interface ComponentDefinition {
  params: Readonly<Record<string, 'int' | 'string' | 'bool'>>
  body: EditorialNode
}

export interface UseNode extends NodeBase {
  kind: 'use'
  component: string
  args: Readonly<Record<string, Binding<number | string | boolean>>>
}

/** Exactly two measurements. Only a leading offset may depend on a sibling. */
export type ConstraintAxis =
  | { start: Binding<number>; end: Binding<number>; size?: never; after?: string }
  | { start: Binding<number>; size: Binding<number>; end?: never; after?: string }
  | { end: Binding<number>; size: Binding<number>; start?: never; after?: never }

export interface ConstraintsNode extends NodeBase {
  kind: 'constraints'
  children: readonly { horizontal: ConstraintAxis; vertical: ConstraintAxis; body: EditorialNode }[]
}

export interface FlowLayout {
  kind: 'flow'
  firstFrames?: readonly TextFrame[]
  evenFrames?: readonly TextFrame[]
  orphans?: number
  widows?: number
  maxPages?: number
  pageMultiple?: number
}

type EditorialLeaf = ImageNode | PathNode | EditorialStoryNode | UseNode | ConstraintsNode
export type EditorialNode = DesignNode<EditorialLeaf>
export type EditorialOutput<Id extends string = string> =
  | Output<Id, EditorialLeaf>
  | (Omit<Output<Id, EditorialLeaf>, 'body' | 'layout' | 'repeat'> & {
      layout: FlowLayout
      body: EditorialStoryNode & { when?: never }
      repeat?: never
    })

export interface EditorialDesign<T extends ValueType = ValueType, Id extends string = string> {
  version: 'design/0.3'
  views?: never
  expression: 'cel-core/0.1'
  schema: StaticSchema<T>
  resources: Readonly<Record<string, ResourceDescriptor>>
  components?: Readonly<Record<string, ComponentDefinition>>
  outputs: readonly EditorialOutput<Id>[]
}

/** The same 0.4 selection descriptor drives paginated grids and nested repeats. */
export interface DynamicRepeat {
  list: Expression
  as: string
  key: Expression
  where?: Binding<boolean>
  /** Names the retained row's {sourceIndex,index,count,first,last} record. */
  meta?: string
}

type Insets = readonly [left: Binding<number>, top: Binding<number>, right: Binding<number>, bottom: Binding<number>]
type Gaps = readonly [dx: Binding<number>, dy: Binding<number>]
export type DynamicRepeatLayout =
  | { kind: 'stack'; axis: 'x' | 'y'; gap?: Binding<number>; size?: Binding<number> }
  | { kind: 'grid'; columns: Binding<number>; gap: Gaps }
  | { kind: 'offset'; axis: 'x' | 'y'; step: Binding<number> }
interface RepeatOf<N> extends NodeBase {
  kind: 'repeat'
  repeat: DynamicRepeat
  layout: DynamicRepeatLayout
  body: N
  empty?: N
}
export interface DynamicRepeatNode extends RepeatOf<DynamicNode> {}

export interface LocalBinding {
  as: string
  value: Expression
}
interface LetOf<N> extends NodeBase {
  kind: 'let'
  /** 1–32 ordered declarations. Each value may refer to preceding declarations. */
  bindings: readonly [LocalBinding, ...LocalBinding[]]
  body: N
}
export interface LetNode extends LetOf<DynamicNode> {}

export interface DynamicLinearGradient {
  kind: 'linear'
  x1: Binding<number>
  x2: Binding<number>
  from: Binding<Color>
  to: Binding<Color>
}
type DynamicShape<K extends 'rect' | 'circle' | 'label'> =
  Omit<Extract<DesignNode, { kind: K }>, 'fill'> & { fill: Binding<Color | DynamicLinearGradient> }
export interface DynamicPathStroke extends Pick<PathStroke, 'cap' | 'join'> {
  width: Binding<number>
  color: Binding<Color>
}
export type DynamicPathNode = Omit<PathNode, 'stroke' | 'fill'> & (
  | { fill: Binding<Color>; stroke?: DynamicPathStroke }
  | { fill: 'none'; stroke: DynamicPathStroke }
)

export type DynamicTextSpan = Omit<TextSpan, 'size'> & { size: Binding<number> }
export type DynamicVerticalTextSpan = Omit<EditorialTextSpan, 'size'> & { size: Binding<number> }
export type DynamicStoryNode = Omit<EditorialStoryNode,
  'lineHeight' | 'baseline' | 'figures' | 'writingMode' | 'direction' | 'spans'> & {
  lineHeight: Binding<number>
  baseline: Binding<number>
  figures?: readonly { image: ImageNode; gutter: Insets }[]
} & (
  | { writingMode: 'vertical-rl'; direction: 'auto'; spans: readonly DynamicVerticalTextSpan[] }
  | { writingMode?: 'horizontal-tb'; direction: StoryNode['direction']; spans: readonly DynamicTextSpan[] }
)

interface ConstraintsOf<N> extends NodeBase {
  kind: 'constraints'
  children: readonly { horizontal: ConstraintAxis; vertical: ConstraintAxis; body: N }[]
}
export interface DynamicConstraintsNode extends ConstraintsOf<DynamicNode> {}
interface GroupOf<N> extends NodeBase {
  kind: 'group'
  opacity?: Binding<number>
  children: readonly N[]
}
type DynamicLeaf =
  | ImageNode | UseNode
  | DynamicPathNode | DynamicStoryNode
  | DynamicShape<'rect'> | DynamicShape<'circle'> | DynamicShape<'label'>
export type DynamicNode = DynamicLeaf | LetNode | DynamicRepeatNode | DynamicConstraintsNode | GroupOf<DynamicNode>

export interface DynamicGridLayout extends Pick<GridLayout, 'kind' | 'pageMultiple'> {
  columns: Binding<number>
  rows: Binding<number>
  padding: Insets
  gap: Gaps
}
type Canvas<Id extends string, N> = Pick<Output<Id>, 'id' | 'after' | 'width' | 'height'> & {
  background?: N
}
type CanvasOutput<Id extends string, N> = Canvas<Id, N> & (
  | { layout: DynamicGridLayout; repeat: DynamicRepeat; body: N; empty?: N }
  | { layout: { kind: 'single' } | WindowsLayout; repeat?: never; body: N; empty?: never }
  | { layout: FlowLayout; repeat?: never; body: DynamicStoryNode & { when?: never }; empty?: never }
)
export type DynamicOutput<Id extends string = string> = CanvasOutput<Id, DynamicNode>
export interface DynamicComponentDefinition {
  params: Readonly<Record<string, ValueType>>
  body: DynamicNode
}
export interface DynamicDesign<T extends ValueType = ValueType, Id extends string = string> {
  version: 'design/0.4'
  views?: never
  expression: 'cel-core/0.2'
  schema: StaticSchema<T>
  resources: Readonly<Record<string, ResourceDescriptor>>
  components?: Readonly<Record<string, DynamicComponentDefinition>>
  outputs: readonly DynamicOutput<Id>[]
}

export interface QueryAggregate {
  op: 'sum' | 'min' | 'max'
  value: Expression
}
export interface QueryOrder {
  value: Expression
  direction: 'asc' | 'desc'
}
export interface QueryView {
  as: string
  from: Expression
  item: string
  where?: Binding<boolean>
  select?: { as: string; fields: Readonly<Record<string, Expression>> }
  orderBy?: readonly [QueryOrder, ...QueryOrder[]]
  groupBy?: Expression
  /** count is always supplied by the engine. */
  aggregates?: Readonly<Record<string, QueryAggregate>> & { count?: never }
}
export type QueryTotal = Readonly<Record<string, QueryInputValue>> & { readonly count: number }
export interface QueryViewResult {
  readonly rows: readonly QueryInputValue[]
  readonly total: QueryTotal
  readonly groups?: readonly {
    readonly key: string | number
    readonly rows: readonly QueryInputValue[]
    readonly total: QueryTotal
  }[]
}

/** Measure each row inside the current box without creating pages. */
export interface ContentRepeatNode<N = QueryNode> extends NodeBase {
  kind: 'repeat'
  repeat: DynamicRepeat
  layout: { kind: 'stack'; axis: 'y'; size: 'content'; gap?: Binding<number> }
  body: SectionEdge<N>
  empty?: N
}
export type QueryNode =
  | DynamicLeaf | ContentRepeatNode
  | LetOf<QueryNode> | RepeatOf<QueryNode> | ConstraintsOf<QueryNode> | GroupOf<QueryNode>

export interface StreamLayout {
  kind: 'stream'
  padding: Insets
  gap: Binding<number>
  pageMultiple?: number
  maxPages?: number
}
export type StreamCellWidth = Binding<number> | { fr: number }
export type MeasuredStory = DynamicStoryNode & {
  frames: 'box'
  writingMode?: 'horizontal-tb'
  when?: never
  exclusions?: never
  figures?: never
}
export interface MeasuredCell {
  width: StreamCellWidth
  height: 'auto'
  body: MeasuredStory
}
export type StreamCell<N = QueryNode> = MeasuredCell | {
  width: StreamCellWidth
  height: 'fill' | Binding<number>
  body: N
}
interface RowBase<N> {
  kind: 'row'
  id: string
  when?: never
  padding?: Insets
  gap?: Binding<number>
  minHeight?: Binding<number>
  background?: N
}
export type SectionEdge<N = QueryNode> = RowBase<N> & { split?: 'avoid'; cells: readonly [StreamCell<N>, ...StreamCell<N>[]] }
export type StreamRow<N = QueryNode> = SectionEdge<N> | (RowBase<N> & {
  /** All cells must have equal resolved line heights. */
  split: 'lines'
  cells: readonly [MeasuredCell, ...MeasuredCell[]]
})
export interface StreamSection<N = QueryNode> {
  kind: 'section'
  id: string
  when?: never
  repeat: DynamicRepeat
  header?: SectionEdge<N>
  footer?: SectionEdge<N>
  body: StreamRow<N> | StreamSection<N>
  empty?: StreamRow<N>
}
export type QueryOutput<Id extends string = string, N = QueryNode> =
  | CanvasOutput<Id, N>
  | (Canvas<Id, N> & {
      layout: StreamLayout
      repeat: DynamicRepeat
      body: StreamRow<N> | StreamSection<N>
      empty?: StreamRow<N>
    })
export interface QueryDesign<T extends QueryValueType = QueryValueType, Id extends string = string> {
  version: 'design/0.5'
  expression: 'cel-core/0.3'
  schema: QuerySchema<T>
  resources: Readonly<Record<string, ResourceDescriptor>>
  views?: readonly QueryView[]
  components?: Readonly<Record<string, {
    params: Readonly<Record<string, QueryValueType>>
    body: QueryNode
  }>>
  outputs: readonly QueryOutput<Id>[]
}

export interface InlineAttachment {
  when?: Binding<boolean>
  width: Binding<number>
  height: Binding<number>
  baseline?: Binding<number>
  gap?: Binding<number>
  body: GraphicNode
}
export interface InlineNode extends NodeBase {
  kind: 'inline'
  spans: readonly [DynamicTextSpan, ...DynamicTextSpan[]]
  direction: StoryNode['direction']
  align: StoryNode['align']
  baseline: Binding<number>
  minScale?: Binding<number>
  maxScale?: Binding<number>
  textLimit?: Binding<number>
  padding?: readonly [Binding<number>, Binding<number>]
  background?: GraphicNode
  before?: InlineAttachment
  after?: InlineAttachment
}
type VectorStroke = Omit<DynamicPathStroke,'width'> & {width:number}
export type VectorLayer = {
  when?: Binding<boolean>
  commands: readonly PathCommand[]
  fillRule: 'evenodd' | 'nonzero'
} & ({ fill: Binding<Color>; stroke?: VectorStroke } | { fill: 'none'; stroke: VectorStroke })
export interface VectorNode extends NodeBase {
  kind: 'vector'
  viewBox: readonly [number,number,number,number]
  fit: 'contain' | 'stretch'
  layers: readonly [VectorLayer, ...VectorLayer[]]
}
export interface PatternNode extends NodeBase {
  kind: 'pattern'
  rows: Binding<number>
  columns: Binding<number>
  tileWidth: Binding<number>
  tileHeight: Binding<number>
  meta?: string
  body: GraphicNode
}
export type GraphicNode =
  | DynamicLeaf | InlineNode | VectorNode | PatternNode | ContentRepeatNode<GraphicNode>
  | LetOf<GraphicNode> | RepeatOf<GraphicNode> | ConstraintsOf<GraphicNode> | GroupOf<GraphicNode>
export interface GraphicDesign<T extends QueryValueType = QueryValueType, Id extends string = string>
  extends Omit<QueryDesign<T, Id>, 'version' | 'components' | 'outputs'> {
  version: 'design/0.6'
  components?: Readonly<Record<string, {
    params: Readonly<Record<string, QueryValueType>>
    body: GraphicNode
  }>>
  outputs: readonly QueryOutput<Id, GraphicNode>[]
}

export type ArgumentBinding = Binding<number | string | boolean> | {
  fields: { readonly [key: string]: ArgumentBinding }
}
export interface ObjectUseNode extends Omit<UseNode,'args'> {
  args: Readonly<Record<string,ArgumentBinding>>
}
export interface ScopeNode extends NodeBase {
  kind: 'scope'
  value: Expression
  as: string
  body: ContainerNode
  empty?: ContainerNode
}
export type Track = { when?: Binding<boolean>; body: ContainerNode } & (
  | { size: Binding<number>; fr?: never; min?: never }
  | { fr: Binding<number>; min?: Binding<number>; size?: never }
)
export interface TracksNode extends NodeBase {
  kind: 'tracks'
  axis: 'x' | 'y'
  padding?: Insets
  gap?: Binding<number>
  children: readonly [Track, ...Track[]]
}
interface ContainerAttachment extends Omit<InlineAttachment,'body'> { body: ContainerNode }
interface ContainerInline extends Omit<InlineNode,'background'|'before'|'after'> {
  background?: ContainerNode
  before?: ContainerAttachment
  after?: ContainerAttachment
}
interface ContainerPattern extends Omit<PatternNode,'body'> { body: ContainerNode }
export type ContainerNode =
  | Exclude<DynamicLeaf,UseNode> | ObjectUseNode | ScopeNode | TracksNode
  | ContainerInline | VectorNode | ContainerPattern | ContentRepeatNode<ContainerNode>
  | LetOf<ContainerNode> | RepeatOf<ContainerNode> | ConstraintsOf<ContainerNode> | GroupOf<ContainerNode>
export interface ContainerDesign<T extends QueryValueType = QueryValueType, Id extends string = string>
  extends Omit<QueryDesign<T, Id>, 'version' | 'components' | 'outputs'> {
  version: 'design/0.7'
  components?: Readonly<Record<string, {
    params: Readonly<Record<string, QueryValueType>>
    body: ContainerNode
  }>>
  outputs: readonly QueryOutput<Id, ContainerNode>[]
}

export type PublicationComposition<Id extends string = string> = Composition<Id, PublicationPaint>
export type PreparedPublication<T extends ValueType = ValueType, Id extends string = string> =
  Prepared<T, Id, PublicationPaint>

export interface BindingDescription<T extends QueryValueType = ValueType> {
  source: string
  type: T
  /** Visible names and their types, not a list of dependencies. */
  scope: Record<string, T>
}
export type PreparedDynamic<T extends ValueType = ValueType, Id extends string = string> =
  PreparedPublication<T, Id> & {
    /** Sorted JSON Pointers to expression objects, without the /cel suffix. */
    readonly bindingPaths: readonly string[]
    describeBinding(path: string): BindingDescription | undefined
  }

type QueryArgs<T extends QueryValueType> =
  {} extends QueryInput<T> ? [input?: QueryInput<T>] : [input: QueryInput<T>]
export interface PreparedQuery<T extends QueryValueType = QueryValueType, Id extends string = string> {
  readonly bindingPaths: readonly string[]
  describeBinding(path: string): BindingDescription<QueryValueType> | undefined
  /** Validate the dataset and run the named views independently of layout. */
  readonly evaluateViews: (...args: QueryArgs<T>) => Readonly<Record<string, QueryViewResult>>
  readonly compose: (...args: QueryArgs<T>) => PublicationComposition<Id>
}
export function preparePublication<const T extends QueryValueType, const Id extends string>(
  source: QueryDesign<T, Id> | GraphicDesign<T, Id> | ContainerDesign<T, Id>,
  bytes?: Readonly<Record<string, Uint8Array>>,
): PreparedQuery<T, Id>
/** The dynamic profile also exposes static binding information for editors. */
export function preparePublication<const T extends ValueType, const Id extends string>(
  source: DynamicDesign<T, Id>,
  bytes?: Readonly<Record<string, Uint8Array>>,
): PreparedDynamic<T, Id>
/** Links all declared resources synchronously and captures a private snapshot. */
export function preparePublication<const T extends ValueType, const Id extends string>(
  source: PublicationDesign<T, Id> | EditorialDesign<T, Id> | DynamicDesign<T, Id>,
  bytes?: Readonly<Record<string, Uint8Array>>,
): PreparedPublication<T, Id>
