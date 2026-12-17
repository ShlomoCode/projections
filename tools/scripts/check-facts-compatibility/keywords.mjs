// The facts compatibility gate's keyword rules: what one schema's own keywords (its `$ref`, type, values and
// constraints) reject that the release's accepted. compare.mjs walks the structure and calls these at each schema.

export const problem = (pointer, message) => ({pointer, message})
export const json = value => JSON.stringify(value)

/** Keywords that may only fall: adding or raising one rejects facts the release accepted. */
export const lowerBounds = ['minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties']
/** Keywords that may only rise. */
export const upperBounds = ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties']
/**
 * A `$ref` left unresolved (compare.mjs resolves this repository's own) that is new or changed: what it accepts can't
 * be compared, so it may reject more. Removing one only loosens; the other keywords catch what replaces it.
 */
function referenceProblems(before, after, pointer) {
  if (after.$ref === undefined || before.$ref === after.$ref) return []
  if (before.$ref === undefined) return [problem(pointer, `$ref added: ${after.$ref}`)]
  return [problem(pointer, `$ref changed from ${before.$ref} to ${after.$ref}`)]
}

export const typesOf = schema => (schema.type === undefined ? undefined : [schema.type].flat())

/** A type the release allowed that is no longer allowed (an integer still is where any number is). */
function typeProblems(before, after, pointer) {
  const old = typesOf(before)
  const now = typesOf(after)
  if (!now) return []
  if (!old) return [problem(pointer, `type added: ${now.join(' | ')}`)]
  const lost = old.filter(type => !now.includes(type) && !(type === 'integer' && now.includes('number')))
  if (!lost.length) return []
  if (lost.length === 1 && lost[0] === 'null') return [problem(pointer, `null is no longer allowed: type ${now.join(' | ')}`)]
  return [problem(pointer, `type changed from ${old.join(' | ')} to ${now.join(' | ')}`)]
}

function valueProblems(before, after, pointer) {
  const problems = []
  if (after.enum && !before.enum) problems.push(problem(pointer, `enum added: ${json(after.enum)}`))
  if (after.enum && before.enum) {
    const kept = new Set(after.enum.map(json))
    const removed = before.enum.map(json).filter(value => !kept.has(value))
    if (removed.length) problems.push(problem(pointer, `enum ${removed.length > 1 ? 'values' : 'value'} ${removed.join(', ')} removed`))
  }
  if ('const' in after && !('const' in before)) problems.push(problem(pointer, `const added: ${json(after.const)}`))
  if ('const' in after && 'const' in before && json(after.const) !== json(before.const)) {
    problems.push(problem(pointer, `const changed from ${json(before.const)} to ${json(after.const)}`))
  }
  return problems
}

/** Each of `keys` added, or moved the way that rejects more: `tighter(old, now)` says whether `now` does. */
function boundProblems(before, after, pointer, keys, tighter, moved) {
  return keys.flatMap(key => {
    if (after[key] === undefined) return []
    if (before[key] === undefined) return [problem(pointer, `${key} added: ${after[key]}`)]
    return tighter(before[key], after[key]) ? [problem(pointer, `${key} ${moved} from ${before[key]} to ${after[key]}`)] : []
  })
}

function constraintProblems(before, after, pointer) {
  const problems = [
    ...boundProblems(before, after, pointer, lowerBounds, (old, now) => now > old, 'raised'),
    ...boundProblems(before, after, pointer, upperBounds, (old, now) => now < old, 'lowered'),
  ]
  if (after.pattern !== undefined && before.pattern === undefined) problems.push(problem(pointer, `pattern added: ${after.pattern}`))
  if (after.pattern !== undefined && before.pattern !== undefined && after.pattern !== before.pattern) {
    problems.push(problem(pointer, `pattern changed from ${before.pattern} to ${after.pattern}`))
  }
  if (after.uniqueItems === true && before.uniqueItems !== true) problems.push(problem(pointer, 'uniqueItems added'))
  return problems
}

/** Each problem with the keywords of the schema at `pointer`, `after`, that `before` didn't have. */
export function keywordProblems(before, after, pointer) {
  return [
    ...referenceProblems(before, after, pointer),
    ...typeProblems(before, after, pointer),
    ...valueProblems(before, after, pointer),
    ...constraintProblems(before, after, pointer),
  ]
}
