// A declaration's label as the list draws it: in the code font whole, or run by run as its extractor declared it.
import type {Entity} from '@githubnext/projections-schemas'
import {identifier, labelRuns, runsFormat, type LabelRun} from '@githubnext/projections-renderer-sdk/presentation'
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

/**
 * A declaration's label in its list, from its character `from` on (all of it by default): as text when that is code
 * whole (its button sets the code font), else run by run.
 */
export function DeclarationLabel({entity, from = 0}: {entity: Entity; from?: number}) {
  const runs = runsFrom(labelRuns(entity), from)
  return runsFormat(runs) === 'code' ? entity.label.slice(from) : <LabelText runs={runs} />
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

/**
 * The font a declaration's button sets: the code font for a qualified name or a label (from its character `from` on)
 * in code whole, else none.
 */
export function declarationFont(entity: Entity, qualified: string | undefined, from = 0): Record<string, string> {
  return qualified !== undefined || runsFormat(runsFrom(labelRuns(entity), from)) === 'code' ? identifier : {}
}
