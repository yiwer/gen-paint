import { readFileSync } from 'node:fs'

// Local integration fixes scoped to harfbuzzjs 1.6.4. Abort on upstream drift.
// No changes to HarfBuzz, its data or its shaping algorithms.
export const lifetime = {
  name:'harfbuzzjs-1.6.4-lifetime',
  setup(build) {
    build.onLoad({filter:/[\\/]harfbuzzjs[\\/]dist[\\/]index\.mjs$/}, ({path}) => {
      let source = readFileSync(path,'utf8')
      const patch = (before,after)=>{
        if (source.split(before).length !== 2) throw new Error('Review harfbuzzjs lifetime integration: '+before)
        source = source.replace(before,after)
      }
      // The numeric Font constructor adds a reference to a borrowed pointer.
      // create_sub_font already returns an owned reference.
      patch('return new Font(exports.hb_font_create_sub_font(this.ptr));',
        `const ptr = exports.hb_font_create_sub_font(this.ptr)
         try { return new Font(ptr) } finally { exports.hb_font_destroy(ptr) }`)
      // The Emscripten table keeps a strong reference to each metric callback.
      // Keep the funcs alive with the font, then release their table slots.
      patch('exports.hb_font_set_funcs(this.ptr, fontFuncs.ptr);',
        'this._metricFunctions = fontFuncs; exports.hb_font_set_funcs(this.ptr, fontFuncs.ptr);')
      patch('track(this, exports.hb_font_funcs_destroy);',
        `const ptr = this.ptr, slots = this._metricSlots = []
         registry.register(this, () => {
           exports.hb_font_funcs_destroy(ptr)
           for(const slot of slots) Module.removeFunction(slot)
         })`)
      for (const name of ['advance','origin']) {
        const setter = 'exports.hb_font_funcs_set_glyph_v_'+name+'_func(this.ptr, funcPtr, 0, 0);'
        patch(setter,'this._metricSlots.push(funcPtr); '+setter)
      }
      return {contents:source,loader:'js'}
    })
  },
}
