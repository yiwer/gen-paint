import { createPlan } from './plan.mjs'
import { encodeSVG } from './paint.mjs'

export { DesignError } from './error.mjs'
export { encodeSVG, encodeSVGRange, validatePaint } from './paint.mjs'

export function prepare(source) {
  return createPlan(source)
}

export function render(source, input = {}) {
  return encodeSVG(prepare(source).compose(input).paint)
}
