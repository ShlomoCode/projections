// `oneOf` exclusivity for the facts compatibility gate. A `oneOf` rejects a value two of its branches accept, so
// adding a branch, or widening one, can reject a fact the release accepted even though every old branch is still
// there. The rule is conservative: a new branch that accepts more than any of the release's branches did is a problem
// when it may overlap another branch, unless the two are provably disjoint (by type, by value, or by a required
// property whose schemas are, such as a `kind` discriminator).
import {json, problem, typesOf} from './keywords.mjs'
import {accepting} from './intersect.mjs'

/** The JSON Schema type of a value. */
function typeOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return Number.isInteger(value) ? 'integer' : typeof value
}

/** Whether a type list allows `type`: an integer is a number. */
const allows = (types, type) => types.includes(type) || (type === 'integer' && types.includes('number'))
/** Whether a value can be of both types. */
const shared = (type, other) => allows([type], other) || allows([other], type)

const valuesOf = schema => ('const' in schema ? [schema.const] : schema.enum)

/** Whether no type one allows is a type the other does. */
function typesDisjoint(a, b) {
  const first = typesOf(a)
  const second = typesOf(b)
  return Boolean(first && second) && !first.some(type => second.some(other => shared(type, other)))
}

/** Whether one allows only values the other can't hold: none in common, or none of a type it allows. */
function valuesDisjoint(a, b) {
  const first = valuesOf(a)
  const second = valuesOf(b)
  if (first && second) return !first.some(value => second.some(other => json(other) === json(value)))
  const [values, types] = first ? [first, typesOf(b)] : [second, typesOf(a)]
  return Boolean(values && types) && !values.some(value => allows(types, typeOf(value)))
}

/** Whether a property one requires has schemas in both that no value meets together, such as two `kind` consts. */
function discriminated(a, b) {
  const required = new Set([...(a.required ?? []), ...(b.required ?? [])])
  return [...required].some(
    name => a.properties?.[name] !== undefined && b.properties?.[name] !== undefined && disjoint(a.properties[name], b.properties[name]),
  )
}

/** Whether no value can meet both schemas, as far as this can prove; false when it can't. */
export function disjoint(a, b) {
  if (a === false || b === false) return true
  const first = accepting(a)
  const second = accepting(b)
  return typesDisjoint(first, second) || valuesDisjoint(first, second) || discriminated(first, second)
}

/**
 * The branches of a new `oneOf` (`branches`, each resolved) that accept more than any of the release's did and may
 * overlap another: `within(index)` says whether one of the release's branches accepts all the new branch at `index`
 * does, and `where(index)` gives a branch's pointer. A pair of widened branches is reported once.
 */
export function overlapProblems(branches, within, where) {
  const widened = branches.map((branch, index) => Boolean(branch) && !within(index))
  const overlapping = (index, position) =>
    position !== index &&
    Boolean(branches[position]) &&
    !(widened[position] && position < index) &&
    !disjoint(branches[index], branches[position])
  return branches.flatMap((_, index) => {
    if (!widened[index]) return []
    return branches
      .map((__, position) => position)
      .filter(position => overlapping(index, position))
      .map(position =>
        problem(where(index), `may overlap oneOf branch ${position}: a value both accept matches two branches, which oneOf rejects`),
      )
  })
}
