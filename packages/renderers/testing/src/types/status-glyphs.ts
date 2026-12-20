// What the `status-glyphs` check measures: change status drawn as a text character where a change icon belongs.

/**
 * How a run of text draws a change's status as a character (`statusGlyphProblem`): a glyph before a status word, a sign
 * alone, a sign before what changed, or a tilde before a count.
 */
export type StatusGlyphProblem = 'before-word' | 'alone' | 'before-value' | 'count'

/** A change status drawn as a text character where the kit's change icon belongs (probe call `statusGlyphs`). */
export interface StatusGlyph {
  /** The entity (or the element) drawing it, described. */
  element: string
  /** The text as drawn, with the word after a glyph drawn apart from it. */
  text: string
  problem: StatusGlyphProblem
}
