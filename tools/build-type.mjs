// Rebuild the offline text engine from the exact npm devDependency lock.
import { lifetime } from './hb-lifetime.mjs'
import { build } from 'esbuild'
import { copyFileSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
mkdirSync('src/vendor', { recursive:true })
const { metafile } = await build({
  plugins:[lifetime],
  stdin:{contents:`
    export * as hb from 'harfbuzzjs'
    export {default as makeBidi} from 'bidi-js'
    export {graphemeSegments} from 'unicode-segmenter/grapheme'
    export {Rules} from '@cto.af/linebreak'
  `, resolveDir: process.cwd() },
  outfile:'src/vendor/type.mjs', platform:'node', target:'node22.12', bundle:true,
  format:'esm', minify:true, metafile:true, legalComments:'inline',
})
copyFileSync('node_modules/harfbuzzjs/dist/harfbuzz.wasm','src/vendor/harfbuzz.wasm')
const modules = new Set(Object.keys(metafile.inputs).map(key =>
  key.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean))
const read = file => readFileSync(file,'utf8').replaceAll('\r\n','\n').trimEnd()
const notices = ['Gen Paint includes harfbuzzjs 1.6.4 with local object lifetime fixes. See tools/hb-lifetime.mjs.']
for (const name of [...modules].sort()) {
  const root = 'node_modules/' + name + '/'
  const { version,repository } = JSON.parse(read(root+'package.json'))
  const license = name === '@cto.af/unicode-trie-runtime' ? 'tools/licenses/unicode-trie.txt' :
    root + (existsSync(root+'LICENSE') ? 'LICENSE' : 'LICENSE.txt')
  notices.push(name+'@'+version+'  '+(repository.url ?? repository), read(license))
}
for (const name of ['HarfBuzz','Unicode']) notices.push(read('tools/licenses/'+name+'.txt'))
writeFileSync('src/vendor/NOTICE.txt', notices.join('\n\n')+'\n')
console.log('Bundled', [...modules])
