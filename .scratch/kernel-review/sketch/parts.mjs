// 几份检查共用的积木：页面组件、从字形反查排版的办法、随机数。
import { design as base, reading } from './demo.mjs'
export { reading }

export const { step, base: first } = base.grid
// 多数检查都要把同一份稿子按这 40 种页高各排一遍。
export const heights = Array.from({ length: 40 }, (_, i) => 120000 + i * 5000)

export const region = { kind: 'region' }, full = { size: { fr: 1 } }
export const columns = n => ({ kind: 'split', axis: 'x', gap: 'gutter', children: [{ ...region, for: Array(n).fill(0) }] })
export const prose = list => ({ kind: 'text', style: 'body', for: '=data.' + list, text: '=row' })
// 报头、页眉和页脚沿用样例的，正文区换成 inside。
const [cover, running, , footer] = base.body.component.children
export const paper = inside => ({ kind: 'split', axis: 'y', children: [cover, running, { kind: 'layer', ...full, pad: [8400, 'margin', 4000, 'margin'], children: [inside] }, footer] })

export const within = ([x, y], q) => x >= q.x && x < q.x + q.w && y > q.y && y <= q.y + q.h
// 每条基线都要落在某个区域里，并且离区域顶边正好是网格的整数倍。
export const stray = r => r.pages.flatMap(p => p.baselines.filter(at => !p.regions.some(q => within(at, q) && (at[1] - q.y - first) % step === 0))).length

// 同一份稿子只换页高，字和先后都不该变，每一行也都该在网格上。数出不合的份数。
export const unsteady = (all, fills = ['ink']) => all.filter(r => stray(r) || fills.some(fill => reading(r, fill) !== reading(all[0], fill))).length

export const random = seed => n => (seed = seed * 48271 % 2147483647) % n
// 让出事件循环，字体占的原生内存才有机会回收。
export const breathe = () => new Promise(setImmediate)
