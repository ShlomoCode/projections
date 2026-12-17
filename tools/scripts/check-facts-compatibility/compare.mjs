// The facts compatibility gate's comparator: whether a fact kind's schema now still accepts every fact its schema at
// the last release did, keyword by keyword. Loosening and additions pass; anything else is a problem, at the JSON
// pointer of the schema it is in (docs/contracts/facts.md#the-compatibility-gate). This walks the schema's structure;
// keywords.mjs compares the keywords of each schema it reaches.
import {keywordProblems, json, problem} from './keywords.mjs'

/** Keywords holding alternatives, every one of the release's still accepted by one of the new schema's. */
const combinators = ['anyOf', 'oneOf']

const segment = name => String(name).replaceAll('~', '~0').replaceAll('/', '~1')
const at = (pointer, ...names) => [pointer, ...names.map(segment)].join('/')
const combinatorOf = schema => combinators.find(key => Array.isArray(schema[key]))
const isSchema = value => typeof value === 'object' && value !== null

/** The schema an absent or `true` schema is: one that accepts anything. */
const accepting = schema => (schema === undefined || schema === true ? {} : schema)

/** What a branch accepts, with what holds beside the alternatives; undefined for `false`, which accepts nothing. */
function branchOf(schema, branch) {
  if (branch === false) return undefined
  const rest = Object.fromEntries(Object.entries(schema).filter(([key]) => !combinators.includes(key)))
  return {...rest, ...accepting(branch)}
}

/** The branches of a schema: its alternatives, or itself when it has none. */
function branchesOf(schema) {
  const key = combinatorOf(schema)
  return {key, branches: key ? schema[key].map(branch => branchOf(schema, branch)) : [schema]}
}

/** A removed branch, as a reader would put it. */
function removedBranch(branch) {
  if (branch.type === 'null') return 'null is no longer allowed: its branch was removed'
  return `branch removed: ${branch.$ref ?? json(branch.type ?? branch)}`
}

/** What a branch is, for pairing it with its counterpart: its `$ref`, else its type, else its `const`. */
const shapeOf = branch => json(branch.$ref ?? branch.type ?? branch.const ?? null)

/**
 * The problems with a branch of the release's that no new branch accepts: against the new branch of its shape it
 * differs least from, else the new schema when it has no alternatives, else its removal.
 */
function unacceptedBranch(branch, index, old, now, where) {
  const candidates = now.branches.flatMap((candidate, position) => (candidate ? [{candidate, position}] : []))
  const sameShape = candidates.filter(({candidate}) => shapeOf(candidate) === shapeOf(branch))
  const compared = sameShape.length || now.key ? sameShape : candidates
  const [closest] = compared
    .map(({candidate, position}) => compareSchemas(branch, candidate, where(now.key, position)))
    .toSorted((a, b) => a.length - b.length)
  return closest ?? [problem(where(old.key, index), removedBranch(branch))]
}

/** Every alternative the release's schema had is still accepted by one of the new schema's. */
function branchProblems(before, after, pointer) {
  const old = branchesOf(before)
  const now = branchesOf(after)
  const switched = old.key === 'anyOf' && now.key === 'oneOf' ? [problem(pointer, 'anyOf became oneOf')] : []
  const where = (key, index) => (key ? at(pointer, key, index) : pointer)
  const accepted = branch => now.branches.some(candidate => candidate && !compareSchemas(branch, candidate).length)
  return [
    ...switched,
    ...old.branches.flatMap((branch, index) => (!branch || accepted(branch) ? [] : unacceptedBranch(branch, index, old, now, where))),
  ]
}

function objectProblems(before, after, pointer) {
  const required = new Set(before.required ?? [])
  const added = (after.required ?? []).filter(name => !required.has(name))
  const properties = Object.entries(before.properties ?? {}).flatMap(([name, schema]) => {
    const where = at(pointer, 'properties', name)
    if (!Object.hasOwn(after.properties ?? {}, name)) return [problem(where, 'property removed')]
    return compareSchemas(schema, after.properties[name], where)
  })
  const additional = at(pointer, 'additionalProperties')
  const closed = after.additionalProperties === false && before.additionalProperties !== false
  return [
    ...added.map(name => problem(at(pointer, 'properties', name), 'newly required')),
    ...properties,
    ...(closed ? [problem(additional, 'additionalProperties turned false')] : []),
    ...(isSchema(after.additionalProperties) ? compareSchemas(before.additionalProperties, after.additionalProperties, additional) : []),
  ]
}

function nestedProblems(before, after, pointer) {
  const items = after.items === undefined ? [] : compareSchemas(before.items, after.items, at(pointer, 'items'))
  const definitions = Object.entries(before.$defs ?? {}).flatMap(([name, schema]) => {
    const where = at(pointer, '$defs', name)
    if (!Object.hasOwn(after.$defs ?? {}, name)) return [problem(where, 'definition removed')]
    return compareSchemas(schema, after.$defs[name], where)
  })
  return [...items, ...definitions]
}

/**
 * What the schema `after` rejects that `before` accepted, each `{pointer, message}` with the JSON pointer (RFC 6901)
 * of the schema it is in: a property removed or retyped (its `$ref`, `type` or `const`, an enum value or null
 * removed), newly required, a constraint added or tightened, `additionalProperties` closed, or an `anyOf`/`oneOf`
 * branch removed; through `properties`, `items`, `additionalProperties`, branches and local `$defs`. Loosening and
 * additions, such as a new optional property, pass. Annotations (`description`, `stability`, …) are not compared.
 */
export function compareSchemas(before, after, pointer = '') {
  if (before === false) return []
  if (after === false) return [problem(pointer, 'now rejects every value')]
  const old = accepting(before)
  const now = accepting(after)
  if (combinatorOf(old) || combinatorOf(now)) return branchProblems(old, now, pointer)
  return [...keywordProblems(old, now, pointer), ...objectProblems(old, now, pointer), ...nestedProblems(old, now, pointer)]
}

/** Whether a kind's schema makes no promise: `"stability": "experimental"` at its root. */
export const isExperimental = schema => schema?.stability === 'experimental'
/** Whether a kind's schema marks it deprecated, `"deprecated": true` at its root, so it may be dropped. */
export const isDeprecated = schema => schema?.deprecated === true

/**
 * The problems with one kind, given its schema at the last release (`released`) and now (`current`), either undefined
 * where the kind doesn't exist. A kind that didn't exist or was experimental in the release imposes nothing; a stable
 * one may be dropped or made experimental only once deprecated, and otherwise changes only additively.
 */
export function compareKind(released, current) {
  if (!released || isExperimental(released)) return []
  if (!current) return isDeprecated(released) ? [] : [problem('', 'stable kind removed without a deprecation')]
  if (isExperimental(current) && !isDeprecated(released) && !isDeprecated(current)) {
    return [problem('', 'stable kind turned experimental without a deprecation')]
  }
  return compareSchemas(released, current)
}
