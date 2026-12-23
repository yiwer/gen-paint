#!/usr/bin/env node
// Verify that every Markdown link in the project is relative and resolves
// to a file inside this repository (and to an existing heading when it
// carries an anchor). External http(s) URLs are listed but not fetched.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const skip = new Set(['node_modules', 'out', 'dist', '.git', 'coverage'])
const files = []
function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (skip.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full)
    else if (name.endsWith('.md')) files.push(full)
  }
}
walk(root)

// Heading identifiers follow GitHub's rules: lowercase, punctuation removed,
// whitespace turned into hyphens, duplicates suffixed with a counter.
function slugs(file) {
  const text = readFileSync(file, 'utf8').replace(/^```.*?^```/gms, '')
  const found = new Set(), seen = new Map()
  for (const match of text.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    let slug = match[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
    const count = seen.get(slug) || 0
    seen.set(slug, count + 1)
    if (count) slug += '-' + count
    found.add(slug)
  }
  return found
}

const problems = []
let links = 0, external = 0
function check(file, raw, line) {
  const target = raw.trim()
  if (/^(https?:|mailto:|ftp:)/i.test(target)) { external++; return }
  links++
  const where = relative(root, file).split(sep).join('/') + ':' + line
  const fail = (reason) => problems.push(where + ' → ' + target + '  [' + reason + ']')
  if (/^([a-z]:[\\/]|\/|file:|\\\\)/i.test(target)) return fail('absolute path')
  const hash = target.indexOf('#')
  const pathPart = hash < 0 ? target : target.slice(0, hash)
  const anchor = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1))
  let resolved = file
  if (pathPart) {
    resolved = resolve(dirname(file), decodeURIComponent(pathPart))
    if (!resolved.startsWith(root + sep) && resolved !== root) return fail('outside the project')
    try { statSync(resolved) } catch { return fail('missing file') }
  }
  if (anchor && /\.md$/i.test(resolved) && !slugs(resolved).has(anchor)) return fail('missing heading')
}

for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) check(file, m[1], i + 1)
    const ref = line.match(/^\[[^\]]+\]:\s*(\S+)/)
    if (ref) check(file, ref[1], i + 1)
  })
}

for (const problem of problems) console.error(problem)
console.log(`${files.length} Markdown files, ${links} relative links, ${external} external URLs, ${problems.length} problems`)
process.exit(problems.length ? 1 : 0)
