// The lifecycle of a pull request artifact's loading indicator (`loading.ts`): shown from the page's first paint, then,
// once the renderer has drawn (or won't), removed; or, when the page couldn't start, turned into its
// failure, which stays.
import {defineMachine, emit, ignore} from '@githubnext/projections-machine'

/** Where the indicator is: showing, gone, or saying the page failed. Each happens at most once. */
export type LoadingState = {readonly kind: 'showing'} | {readonly kind: 'gone'} | {readonly kind: 'failed'}

/** What moves the indicator on. */
export type LoadingEvent =
  /** The stage's renderer has drawn, or won't: its status is no longer `loading`, or the view showed its own failure. */
  | {readonly type: 'drawn'}
  /** The page couldn't start, for `message`. */
  | {readonly type: 'failed'; readonly message: string}

/** What a step asks of the page: take the indicator away, or say why the page couldn't start. */
export type LoadingEffect = {readonly type: 'remove'} | {readonly type: 'fail'; readonly message: string}

/** What a state keeps running: watching the view for its first drawing. */
export interface LoadingActivity {
  readonly type: 'watch'
  readonly key: 'watch'
}

export const loadingMachine = defineMachine<LoadingState, LoadingEvent, LoadingEffect, LoadingActivity>()({
  states: {
    showing: {
      on: {
        drawn: () => emit({kind: 'gone'} as const, {type: 'remove'} as const),
        failed: (_state, event) => emit({kind: 'failed'} as const, {type: 'fail', message: event.message} as const),
      },
      activities: () => [{type: 'watch', key: 'watch'}],
    },
    gone: {on: {drawn: ignore, failed: ignore}},
    failed: {on: {drawn: ignore, failed: ignore}},
  },
})
