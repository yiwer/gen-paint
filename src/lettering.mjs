// The canonical 5 x 7 alphabet. Each row's highest bit is the left cell.
import rows from '../spec/lettering.json' with { type: 'json' }
export const alphabet = Object.freeze(Object.fromEntries(
  Object.entries(rows).map(([c, bits]) => [c, Object.freeze([...bits])])
))

export function lettering(text, x, y, unit, fill, emit) {
  for (const c of text) {
    alphabet[c].forEach((bits, row) => {
      let col = 0
      while (col < 5) {
        if (!(bits & (16 >> col))) { col++; continue }
        const start = col++
        while (col < 5 && bits & (16 >> col)) col++
        emit({ op: 'rect', x: x + start * unit, y: y + row * unit, width: (col - start) * unit, height: unit, fill })
      }
    })
    x += 6 * unit
  }
}
