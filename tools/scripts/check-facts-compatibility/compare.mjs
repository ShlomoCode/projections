// The facts compatibility gate's comparator: whether a fact kind's schema now still accepts every fact its schema at
// the last release did, keyword by keyword. Loosening and additions pass; anything else is a problem, at the JSON
// pointer of the schema it is in (docs/contracts/facts.md#the-compatibility-gate). This walks the schema's structure,
// following each `$ref` into its target in the same revision (references.mjs); keywords.mjs compares the keywords of
// each schema it reaches.
import {accepting, combinatorOf, intersect, without} from './intersect.mjs'
import {keywordProblems, json, problem} from './keywords.mjs'
import {overlapProblems} from './overlap.mjs'
import {resolver, rooted} from './references.mjs'

const segment = name => String(name).replaceAll('~', '~0').replaceAll('/', '~1')
const at = (pointer, ...names) => [pointer, ...names.map(segment)].join('/')
const isSchema = value => typeof value === 'object' && value !== null

/**
 * `schema` with each `$ref` it starts with replaced by its target, intersected with the keywords beside it, while
 * `resolve` finds the target: `{node, followed}`, `followed` the references it went through.
 */
function dereferenced(schema, resolve) {
  let node = schema
  const followed = []
  while (isSchema(node) && typeof node.$ref === 'string' && !followed.includes(node.$ref)) {
    const target = resolve(node.$ref)
    if (target === undefined) break
    followed.push(node.$ref)
    node = intersect(without(node, ['$ref']), target)
  }
  return {node, followed}
}

/** What a branch accepts: it and what holds beside the alternatives, together; undefined for one accepting nothing. */
function branchOf(schema, branch) {
  const met = intersect(without(schema, ['anyOf', 'oneOf']), branch)
  return met === false ? undefined : met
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
 * differs least from (the one in its place on a tie), else the new schema when it has no alternatives, else its
 * removal.
 */
function unacceptedBranch(branch, index, old, now, where, context) {
  const candidates = now.branches.flatMap((candidate, position) => (candidate ? [{candidate, position}] : []))
  const sameShape = candidates.filter(({candidate}) => shapeOf(candidate) === shapeOf(branch))
  const compared = sameShape.length || now.key ? sameShape : candidates
  const [closest] = compared
    .map(({candidate, position}) => ({position, problems: compareSchemas(branch, candidate, where(now.key, position), context)}))
    .toSorted((a, b) => a.problems.length - b.problems.length || Number(b.position === index) - Number(a.position === index))
  return closest?.problems ?? [problem(where(old.key, index), removedBranch(branch))]
}

/**
 * Every alternative the release's schema had is still accepted by one of the new schema's, and a new `oneOf` gains no
 * branch that may overlap another (overlap.mjs).
 */
function branchProblems(before, after, pointer, context) {
  const old = branchesOf(before)
  const now = branchesOf(after)
  const switched = old.key === 'anyOf' && now.key === 'oneOf' ? [problem(pointer, 'anyOf became oneOf')] : []
  const where = (key, index) => (key ? at(pointer, key, index) : pointer)
  const accepted = branch => now.branches.some(candidate => candidate && !compareSchemas(branch, candidate, '', context).length)
  // Whether a new branch accepts nothing more than an old one: compared the other way round, so each side resolves its
  // references in its own revision.
  const reversed = {old: context.now, now: context.old, active: new Set()}
  const within = index => old.branches.some(branch => branch && !compareSchemas(now.branches[index], branch, '', reversed).length)
  const resolved = now.branches.map(branch => branch && dereferenced(branch, context.now).node)
  return [
    ...switched,
    ...old.branches.flatMap((branch, index) =>
      !branch || accepted(branch) ? [] : unacceptedBranch(branch, index, old, now, where, context),
    ),
    ...(now.key === 'oneOf' ? overlapProblems(resolved, within, index => where(now.key, index)) : []),
  ]
}

function objectProblems(before, after, pointer, context) {
  const required = new Set(before.required ?? [])
  const added = (after.required ?? []).filter(name => !required.has(name))
  const properties = Object.entries(before.properties ?? {}).flatMap(([name, schema]) => {
    const where = at(pointer, 'properties', name)
    if (!Object.hasOwn(after.properties ?? {}, name)) return [problem(where, 'property removed')]
    return compareSchemas(schema, after.properties[name], where, context)
  })
  const additional = at(pointer, 'additionalProperties')
  const closed = after.additionalProperties === false && before.additionalProperties !== false
  const opened = isSchema(after.additionalProperties)
  return [
    ...added.map(name => problem(at(pointer, 'properties', name), 'newly required')),
    ...properties,
    ...(closed ? [problem(additional, 'additionalProperties turned false')] : []),
    ...(opened ? compareSchemas(before.additionalProperties, after.additionalProperties, additional, context) : []),
  ]
}

function nestedProblems(before, after, pointer, context) {
  const items = after.items === undefined ? [] : compareSchemas(before.items, after.items, at(pointer, 'items'), context)
  const definitions = Object.entries(before.$defs ?? {}).flatMap(([name, schema]) => {
    const where = at(pointer, '$defs', name)
    if (!Object.hasOwn(after.$defs ?? {}, name)) return [problem(where, 'definition removed')]
    return compareSchemas(schema, after.$defs[name], where, context)
  })
  return [...items, ...definitions]
}

/** The comparison of two schemas with their references followed. */
function compareResolved(before, after, pointer, context) {
  if (before === false) return []
  if (after === false) return [problem(pointer, 'now rejects every value')]
  const old = accepting(before)
  const now = accepting(after)
  if (combinatorOf(old) || combinatorOf(now)) return branchProblems(old, now, pointer, context)
  return [
    ...keywordProblems(old, now, pointer),
    ...objectProblems(old, now, pointer, context),
    ...nestedProblems(old, now, pointer, context),
  ]
}

/**
 * The context of a comparison: how each side resolves references (`load(url)` for the release's documents, `load`
 * for this checkout's), and the pairs of references being compared, so a recursive schema compares each pair once.
 */
export function comparison(before, after, {loadBefore, loadAfter} = {}) {
  return {old: resolver(before, loadBefore), now: resolver(after, loadAfter), active: new Set()}
}

/**
 * What the schema `after` rejects that `before` accepted, each `{pointer, message}` with the JSON pointer (RFC 6901)
 * of the schema it is in: a property removed or retyped (its `type` or `const`, an enum value or null removed, or a
 * `$ref` that can't be followed added or changed), newly required, a constraint added or tightened,
 * `additionalProperties` closed, an `anyOf`/`oneOf` branch removed, or a `oneOf` branch that may overlap another;
 * through `properties`, `items`, `additionalProperties`, branches, local `$defs` and the targets of the references
 * `context` resolves (`comparison`). Loosening and additions, such as a new optional property or a reference
 * removed, pass. Annotations (`description`, `stability`, …) are not compared.
 */
export function compareSchemas(before, after, pointer = '', context = comparison(before, after)) {
  const old = dereferenced(before, context.old)
  const now = dereferenced(after, context.now)
  if (!old.followed.length && !now.followed.length) return compareResolved(before, after, pointer, context)
  const pair = json([old.followed, now.followed])
  if (context.active.has(pair)) return []
  context.active.add(pair)
  // A problem in what the reference resolved to says which reference; one in the definitions beside it doesn't.
  const through = now.followed[0] ?? old.followed[0]
  const annotated = found => !found.message.includes('(through $ref') && !found.pointer.startsWith(at(pointer, '$defs'))
  const problems = compareResolved(old.node, now.node, pointer, context).map(found =>
    annotated(found) ? {...found, message: `${found.message} (through $ref ${through})`} : found,
  )
  context.active.delete(pair)
  return problems
}

/** Whether a kind's schema makes no promise: `"stability": "experimental"` at its root. */
export const isExperimental = schema => schema?.stability === 'experimental'
/** Whether a kind's schema marks it deprecated, `"deprecated": true` at its root, so it may be dropped. */
export const isDeprecated = schema => schema?.deprecated === true

/**
 * The problems with one kind, given its schema at the last release (`released`) and now (`current`), either undefined
 * where the kind doesn't exist, and loaders for the published schemas their references name in each (`comparison`).
 * A kind that didn't exist or was experimental in the release imposes nothing; a stable one may be dropped or made
 * experimental only once deprecated, and otherwise changes only additively.
 */
export function compareKind(released, current, loaders = {}) {
  if (!released || isExperimental(released)) return []
  if (!current) return isDeprecated(released) ? [] : [problem('', 'stable kind removed without a deprecation')]
  if (isExperimental(current) && !isDeprecated(released) && !isDeprecated(current)) {
    return [problem('', 'stable kind turned experimental without a deprecation')]
  }
  const before = rooted(released)
  const after = rooted(current)
  return compareSchemas(before, after, '', comparison(before, after, loaders))
}
