import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DesignError, prepare } from 'gen-paint'
import { encodeSVG, validatePaint } from 'gen-paint/paint'

const file = new URL('../conformance/vectors.json', import.meta.url)
const read = url => JSON.parse(readFileSync(url, 'utf8'))
const suite = read(file)
const fixtures = new Map(Object.entries(suite.fixtures).map(([name, pair]) => [name, {
  design: read(new URL(pair.design, file)),
  data: read(new URL(pair.data, file)),
}]))

// A strict subset of JSON Patch. A typo in a vector is a test failure, never an
// expected SDK error. Pointers always address a member, never the entire root.
function target(root, path) {
  assert.match(path, /^\//)
  assert.doesNotMatch(path, /~(?![01])/)
  const parts = path.slice(1).split('/').map(s => s.replaceAll('~1', '/').replaceAll('~0', '~'))
  const key = parts.pop()
  let parent = root
  for (const part of parts) {
    assert.ok(Object.hasOwn(parent, part), path)
    parent = parent[part]
  }
  assert.ok(parent !== null && typeof parent === 'object', path)
  return { parent, key }
}

function patch(root, ops) {
  for (const edit of ops) {
    const { op, path, value } = edit
    assert.ok(['add', 'replace', 'remove'].includes(op))
    assert.equal(Object.hasOwn(edit, 'value'), op !== 'remove')
    const { parent, key } = target(root, path)
    if (op !== 'add') assert.ok(Object.hasOwn(parent, key), path)
    if (Array.isArray(parent)) {
      assert.match(key, /^(0|[1-9][0-9]*|-)$/)
      const i = key === '-' ? parent.length : Number(key)
      assert.ok(i <= parent.length)
      if (op === 'remove') parent.splice(i, 1)
      else parent.splice(i, op === 'add' ? 0 : 1, structuredClone(value))
    } else if (op === 'remove') {
      delete parent[key]
    } else {
      Object.defineProperty(parent, key, {
        value: structuredClone(value), enumerable: true, writable: true, configurable: true,
      })
    }
  }
}

assert.equal(suite.version, 'design-vectors/0.1')
assert.equal(new Set(suite.cases.map(v => v.id)).size, suite.cases.length)
for (const v of suite.cases) {
  test(v.id + ' · ' + v.rule, () => {
    const pair = structuredClone(fixtures.get(v.fixture))
    assert.ok(pair, v.fixture)
    patch(pair, v.patch)
    const run = () => {
      const { facts, paint } = prepare(pair.design).compose(pair.data)
      // Cross the interchange boundary without carrying host object identity.
      const replay = JSON.parse(JSON.stringify(paint))
      patch(replay, v.paintPatch ?? [])
      validatePaint(replay)
      const svg = encodeSVG(replay)
      assert.equal(svg.length, replay.pages.length)
      return { facts, replay }
    }
    const { error, facts, pages, paintAt } = v.expect
    if (error) {
      assert.throws(run, e => {
        assert.ok(e instanceof DesignError)
        assert.deepEqual({ phase: e.phase, code: e.code, path: e.path }, error)
        return true
      })
    } else {
      const result = run()
      assert.deepEqual(result.facts, facts)
      assert.equal(result.replay.pages.length, pages)
      for (const [path, value] of Object.entries(paintAt)) {
        const { parent, key } = target(result.replay, path)
        assert.deepEqual(parent[key], value, path)
      }
    }
  })
}
