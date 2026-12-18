// A declaration's label as the list draws it: in the code font whole, or run by run as its extractor declared it.
import type {Entity} from '@githubnext/projections-schemas'
import {labelRuns, normalizedRuns, runsFormat, type LabelRun} from '@githubnext/projections-renderer-sdk/presentation'
import {Identifier, LabelText} from '@githubnext/projections-renderer-kit/react'

/**
 * Whether a declaration's label is code whole, as an undeclared one is: set as one identifier. A label its extractor
 * declares in words, or as runs of words and code (an operation's `GET` before its path), is set run by run
 * (`LabelText`). No vocabulary applies to `api/v0`, so an item's own declaration is all there is.
 */
export const inCode = (entity: Entity): boolean => runsFormat(labelRuns(entity)) === 'code'

/**
 * A label's runs from its character `from` on, each run in its format: what a route's name shows after its method's
 * pill (`POST ` cut from `POST newPet (webhook)` leaves `newPet` in code and ` (webhook)` in words).
 */
export function runsFrom(runs: readonly LabelRun[], from: number): LabelRun[] {
  let skip = from
  const kept: LabelRun[] = []
  for (const run of runs) {
    if (skip >= run.text.length) {
      skip -= run.text.length
      continue
    }
    kept.push({...run, text: run.text.slice(skip)})
    skip = 0
  }
  return kept
}

/** A label's runs between its characters `from` and `to`. */
function runsWithin(runs: readonly LabelRun[], from: number, to: number): LabelRun[] {
  let start = 0
  const kept: LabelRun[] = []
  for (const run of runs) {
    const end = start + run.text.length
    const text = run.text.slice(Math.max(from - start, 0), Math.max(to - start, 0))
    if (text) kept.push({...run, text})
    start = end
  }
  return kept
}

/** How many characters two strings share at their ends, from their last, at most `limit`. */
function sharedEnd(a: string, b: string, limit: number): number {
  let shared = 0
  while (shared < limit && a[a.length - 1 - shared] === b[b.length - 1 - shared]) shared++
  return shared
}

/** How many characters two strings share at their starts, at most `limit`. */
function sharedStart(a: string, b: string, limit: number): number {
  let shared = 0
  while (shared < limit && a[shared] === b[shared]) shared++
  return shared
}

/**
 * The runs of a name a compact list writes from a declaration's label (`rowNames`): its qualified name (`Pet.field3`,
 * its containers before its label), a route without its section's prefix (`GET /pets` of `GET /api/pets`), or either
 * with a note after it. What it keeps of the label at its end, then at its start, keeps the label's declared runs, so a
 * label in words stays in words however long the list; what it adds or puts in their place, the containers and
 * separators of a qualified name, is code.
 */
export function shownRuns(entity: Entity, shown: string): LabelRun[] {
  const {label} = entity
  const end = sharedEnd(label, shown, Math.min(label.length, shown.length))
  const start = sharedStart(label, shown, Math.min(label.length, shown.length) - end)
  const runs = labelRuns(entity)
  return normalizedRuns([
    ...runsWithin(runs, 0, start),
    {text: shown.slice(start, shown.length - end), format: 'code'},
    ...runsWithin(runs, label.length - end, label.length),
  ])
}

/**
 * A relabelled declaration's previous label, struck through and cut short, in its fonts. Its outermost element is the
 * box that cuts it (`pk-truncate`), with the strike inside, so in its row's flex line it shrinks to an ellipsis before
 * the current name does.
 */
export function PreviousLabel({previous}: {previous: Entity}) {
  if (inCode(previous)) {
    return (
      <Identifier truncate title={previous.label}>
        <del>{previous.label}</del>
      </Identifier>
    )
  }
  return <LabelText runs={labelRuns(previous)} truncate="end" removed />
}
