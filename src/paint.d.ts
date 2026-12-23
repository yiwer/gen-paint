/** Opaque sRGB. The validator checks all six hexadecimal digits. */
export type Color = `#${string}`

export interface LinearGradient {
  kind: 'linear'
  x1: number
  x2: number
  from: Color
  to: Color
}
export type Fill = Color | LinearGradient

interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** Coordinates and lengths are integer micrometres. Opacity is in thousandths. */
export type PaintOp<Extra = never> =
  | Extra
  | (Bounds & { op: 'rect'; fill: Fill })
  | { op: 'circle'; cx: number; cy: number; r: number; fill: Fill }
  | { op: 'layer'; opacity: number; ops: readonly PaintOp<Extra>[] }
  | (Bounds & { op: 'clip'; ops: readonly PaintOp<Extra>[] })

export interface PaintPage<Op = PaintOp> {
  width: number
  height: number
  ops: readonly Op[]
}

export interface Paint {
  version: 'paint/0.1'
  pages: readonly PaintPage[]
  assets?: never
  outlines?: never
}

/** Absolute coordinates. Each subpath must match M (L|Q|C)+ Z?. */
export type PathCommand =
  | readonly [op: 'M' | 'L', x: number, y: number]
  | readonly [op: 'Q', cx: number, cy: number, x: number, y: number]
  | readonly [op: 'C', c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number]
  | readonly [op: 'Z']

export interface PathStroke {
  color: Color
  width: number
  join: 'round' | 'bevel'
  cap: 'butt' | 'round' | 'square'
}

export type PathStyle<Dynamic = never> = {
  commands: readonly PathCommand[]
  fillRule: 'nonzero' | 'evenodd'
} & (
  | { fill: Color | Dynamic; stroke?: PathStroke }
  | { fill: 'none'; stroke: PathStroke }
)

export type ImageMediaType = 'image/png' | 'image/jpeg'
export interface ImageAsset {
  mediaType: ImageMediaType
  sha256: string
  /** Original pixel dimensions. Placed bounds use micrometres. */
  width: number
  height: number
  base64: string
}

export type PublicationOp = PaintOp<
  | ({ op: 'path' } & PathStyle)
  | (Bounds & { op: 'image'; asset: string })
  | { op: 'outline'; ref: string; x: number; y: number; fill: Color }
>

export interface PublicationPaint {
  version: 'paint/0.2'
  pages: readonly PaintPage<PublicationOp>[]
  assets: Readonly<Record<string, ImageAsset>>
  outlines: Readonly<Record<string, readonly PathCommand[]>>
}

export type PaintDocument = Paint | PublicationPaint

/** Throws a DesignError for invalid input. Does not construct SVG. */
export function validatePaint(paint: unknown): asserts paint is PaintDocument
/** Validates the entire document and emits one independent SVG per page. */
export function encodeSVG(paint: PaintDocument): string[]
/** Validates the entire document and emits the nonempty zero-based interval [start, end). */
export function encodeSVGRange(paint: PaintDocument, start: number, end: number): string[]
