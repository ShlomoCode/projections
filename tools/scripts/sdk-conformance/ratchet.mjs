// The gaps' ratchet: a gap can only be removed. Compared with the base revision's suite, a gap is new only for a case
// the base didn't have or an SDK it didn't run it in (a new case, family, tier or SDK); a gap for a case an SDK ran
// there would drop coverage, however the ceiling changed.
import {parse} from 'yaml'

const fixtures = 'packages/schemas/fixtures'

/** `text` as JSON, or undefined when there is none. */
const json = text => (text === undefined ? undefined : JSON.parse(text))

/**
 * Each `<family>/<case>` an SDK ran in the base revision, by language, from the files `show` reads there (undefined
 * for one it doesn't have); undefined when the base had no suite.
 */
function ranInBase(show, languages) {
  const contract = json(show(`${fixtures}/sdk/contract.json`))
  if (!contract?.families) return undefined
  const ran = new Map()
  for (const language of languages) {
    const sdk = parse(show(`.sdks/${language}.yaml`) ?? 'null')
    if (!sdk) continue
    const tiers = new Set(['core', ...sdk.tiers])
    const keys = contract.families
      .filter(family => tiers.has(family.tier))
      .flatMap(family => {
        const cases = family.cases
          ? (json(show(`${fixtures}/${family.cases}`))?.cases ?? [])
          : contract.constants.map(({name}) => ({id: name}))
        return cases.map(({id}) => `${family.name}/${id}`)
      })
    ran.set(language, new Set(keys))
  }
  return ran
}

/** The gaps `gaps` adds for cases an SDK ran in the base revision, `base`, whose files `show` reads. */
export function addedGaps(gaps, base, show) {
  const before = json(show(`${fixtures}/sdk/gaps.json`))
  const ran = ranInBase(show, Object.keys(gaps.gaps))
  if (!before || !ran) return []
  return Object.entries(gaps.gaps).flatMap(([language, declared]) =>
    Object.keys(declared)
      .filter(key => !(key in (before.gaps[language] ?? {})) && ran.get(language)?.has(key))
      .map(
        key =>
          `gaps.json: ${language} adds a gap for ${key}, which it ran in ${base.slice(0, 12)}: a gap can only be removed, so make the case pass`,
      ),
  )
}
