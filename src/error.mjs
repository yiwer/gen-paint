export class DesignError extends Error {
  constructor(phase, code, path, detail = '') {
    super([phase, code, path, detail].filter(Boolean).join(' '))
    this.name = 'DesignError'
    this.phase = phase
    this.code = code
    this.path = path
    this.detail = detail
  }
}

export function fail(phase, code, path, detail = '') {
  throw new DesignError(phase, code, path, detail)
}
