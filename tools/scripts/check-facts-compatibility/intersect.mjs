// Intersections of schemas for the facts compatibility gate: one schema a value meets exactly when it meets both, so
// the comparator can walk an `anyOf`/`oneOf` branch together with the constraints beside it, or a `$ref`'s target
// together with the keywords beside the `$ref`, rather than letting either side's keywords replace the other's.
import {json, lowerBounds, typesOf, upperBounds} from './keywords.mjs'

/** Keywords holding alternatives. */
export const combinators = ['anyOf', 'oneOf']
export const combinatorOf = schema => combinators.find(key => Array.isArray(schema[key]))

/** The schema an absent or `true` schema is: one that accepts anything. */
export const accepting = schema => (schema === undefined || schema === true ? {} : schema)

/** `schema` without the keywords `keys`. */
export const without = (schema, keys) => Object.fromEntries(Object.entries(schema).filter(([key]) => !keys.includes(key)))

/** The types both allow, an integer being a number. */
function commonTypes(a, b) {
  const first = typesOf({type: a})
  const second = typesOf({type: b})
  const allows = (types, type) => types.includes(type) || (type === 'integer' && types.includes('number'))
  return [...new Set([...first.filter(type => allows(second, type)), ...second.filter(type => allows(first, type))])]
}

/** Each property both declare, as the intersection of its two schemas; the others as their one schema says. */
function commonProperties(a, b) {
  return Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].map(name => [
      name,
      Object.hasOwn(a, name) && Object.hasOwn(b, name) ? intersect(a[name], b[name]) : (a[name] ?? b[name]),
    ]),
  )
}

/** How each keyword both schemas have combines: the stricter of the two, or both at once. */
const merges = {
  required: (a, b) => [...new Set([...a, ...b])],
  properties: commonProperties,
  $defs: (a, b) => ({...a, ...b}),
  type: commonTypes,
  enum: (a, b) => a.filter(value => b.some(other => json(other) === json(value))),
  additionalProperties: (a, b) => intersect(a, b),
  items: (a, b) => intersect(a, b),
  uniqueItems: (a, b) => a || b,
  ...Object.fromEntries(lowerBounds.map(key => [key, Math.max])),
  ...Object.fromEntries(upperBounds.map(key => [key, Math.min])),
}

/**
 * A schema accepting what both `a` and `b` accept (`false` for one that accepts nothing). When both hold alternatives,
 * `b`'s are kept in each of `a`'s, so a value still meets one of each. A keyword with no stricter form, such as two
 * different patterns, keeps `b`'s.
 */
export function intersect(a, b) {
  if (a === false || b === false) return false
  const first = accepting(a)
  const second = accepting(b)
  if ('const' in first && 'const' in second && json(first.const) !== json(second.const)) return false
  const own = combinatorOf(first)
  const other = combinatorOf(second)
  if (own && other) {
    const alternatives = {[other]: second[other]}
    return {...intersect(without(first, [own]), without(second, [other])), [own]: first[own].map(branch => intersect(branch, alternatives))}
  }
  const merged = {...first, ...second}
  for (const [key, merge] of Object.entries(merges)) {
    if (first[key] !== undefined && second[key] !== undefined) merged[key] = merge(first[key], second[key])
  }
  return merged
}
