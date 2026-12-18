// Two texts merged token by token, a separator never marked on its own.

import type {Segment, Side} from './signature.js'
import {tokenSteps, tokenize} from './tokens.js'

/** How a merged signature's runs are added: in order, a run joined to the one before it when they are alike. */
export type Push = (text: string, kind: Segment['kind'], options?: {quiet?: boolean; side?: Side}) => void

/**
 * A token that only separates: a `,` or `;` between parameters, type members or list items, or a `|` between a union's
 * members or a GraphQL directive's locations.
 */
const separator = /^[,;|]$/u
const space = /^\s+$/u

/**
 * A changed run's tokens, each quiet when it is a separator (`,`, `;`, `|`) or the white space beside one, unless the run is
 * nothing but separators and white space: then its change would not show at all, so it keeps its mark.
 */
function quietTokens(tokens: readonly string[]): boolean[] {
  if (tokens.every(token => separator.test(token) || space.test(token))) return tokens.map(() => false)
  const separates = (index: number) => separator.test(tokens[index] ?? '')
  return tokens.map((token, index) => separates(index) || (space.test(token) && (separates(index - 1) || separates(index + 1))))
}

/**
 * Two texts merged by their longest common token subsequence, or, when long, member by member (`tokenSteps`). Within
 * each run of changes, a separator is quiet (`quietTokens`): `, signal?: AbortSignal` added marks `signal?: AbortSignal`.
 */
export function tokenSegments(before: string, after: string, push: Push): void {
  // The same text is the same, however long.
  if (before === after) {
    push(before, 'same')
    return
  }
  let run: {token: string; kind: 'removed' | 'added'}[] = []
  const flush = () => {
    for (const kind of ['removed', 'added'] as const) {
      const tokens = run.filter(step => step.kind === kind).map(step => step.token)
      const quiet = quietTokens(tokens)
      for (const [index, token] of tokens.entries()) push(token, kind, {quiet: quiet[index] === true})
    }
    run = []
  }
  for (const step of tokenSteps(tokenize(before), tokenize(after))) {
    if (step.kind === 'same') {
      flush()
      push(step.token, 'same')
    } else run.push({token: step.token, kind: step.kind})
  }
  flush()
}

/**
 * The separator a parameter added, removed or moved brings with it (`, `), quiet; anything else in it is no separator and
 * keeps its mark, so Python's `*` or `/` marker added with a parameter (`, *, `) still shows.
 */
export function pushSeparator(text: string, kind: Segment['kind'], push: Push, side?: Side): void {
  for (const token of tokenize(text)) {
    const quiet = separator.test(token) || space.test(token)
    push(token, kind, {quiet, ...(side ? {side} : {})})
  }
}
