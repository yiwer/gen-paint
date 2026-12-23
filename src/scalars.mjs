import { fail } from './error.mjs'

const limit = 9007199254740991n
const monthDays = [0,31,28,31,30,31,30,31,31,30,31,30,31]

export function validDate(value) {
  if (typeof value !== 'string' || value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const year = Number(value.slice(0,4)), month = Number(value.slice(5,7)), day = Number(value.slice(8))
  if (year===0 || month<1 || month>12 || day===0) return false
  const leap = year%4===0 && (year%100!==0 || year%400===0)
  const days = month===2 && leap ? 29 : monthDays[month]
  return day<=days
}

// A coefficient has at most 16 digits, plus an optional sign and separator.
// Bound the input before constructing any BigInt from external text.
const decimalForms = Array.from({length:10}, (_, scale) =>
  new RegExp('^-?(?:0|[1-9][0-9]*)'+(scale ? '\\.[0-9]{'+scale+'}' : '')+'$'))

export function validDecimal(type, value) {
  if (typeof value !== 'string' || value.length>18 || !decimalForms[type.decimal].test(value)) return false
  const n = coefficient(value)
  return n>=-limit && n<=limit && !(n===0n && value[0]==='-')
}

// Called on already checked int and decimal values by the CEL and view evaluators.
export function coefficient(value) {
  return BigInt(typeof value==='string' ? value.replace('.','') : value)
}

export function fromCoefficient(type, n, path) {
  if (n < -limit || n > limit) fail('evaluate','INT_RANGE',path)
  if (type==='int') return Number(n)
  const scale = type.decimal
  if (!scale) return String(n)
  const digits = (n<0n ? -n : n).toString().padStart(scale+1,'0')
  return (n<0n ? '-' : '')+digits.slice(0,-scale)+'.'+digits.slice(-scale)
}

// Dates are canonical year-month-day strings. Text ordering is by UTF-16 code unit.
export function compareValues(type, a, b) {
  if (Object.hasOwn(type,'decimal')) {
    a = coefficient(a)
    b = coefficient(b)
  }
  return a<b ? -1 : a>b ? 1 : 0
}

// Sum is a single operation, independent of row order. Only its final result
// must fit the value domain, unlike a sequence of CEL additions.
export function sumValues(type, values, path) {
  let total = 0n
  for (const value of values) total += coefficient(value)
  return fromCoefficient(type,total,path)
}
