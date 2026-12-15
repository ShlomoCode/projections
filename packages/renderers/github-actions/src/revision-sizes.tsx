// Each card's size in a staged comparison: the larger of its two revisions', so a card never resizes while scrubbing.
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {DrawnContext, HeldPane} from '@githubnext/projections-renderer-kit/react'
import {revision} from './model.js'
import type {Frame} from './values.js'
import {TriggerCard} from './trigger.js'
import {JobCard} from './job.js'
import {sameSizes, type Size} from './stage.js'
import {settledRow} from './staged.js'
import type {Graph} from './graph.js'

/** The revisions a staged comparison draws a card in: Before, then After. */
const revisions = ['before', 'after'] as const

/** Bumped whenever the document's fonts finish loading, so text measured in a fallback face is measured again. */
function useFontGeneration(): number {
  const [generation, setGeneration] = useState(0)
  useEffect(() => {
    const fonts = typeof document === 'undefined' ? undefined : document.fonts
    let live = true
    const loaded = () => {
      if (live) setGeneration(value => value + 1)
    }
    fonts?.addEventListener('loadingdone', loaded)
    // Fonts that were already loading when the cards were first measured.
    void fonts?.ready.then(loaded)
    return () => {
      live = false
      fonts?.removeEventListener('loadingdone', loaded)
    }
  }, [])
  return generation
}

/** How many of each shown job's needs each revision leaves out (`hiddenNeeds`), by row ID. */
type Hidden = Record<(typeof revisions)[number], ReadonlyMap<string, number>>

interface Measured {
  graph: Graph
  generation: number
  sizes: Map<string, Size>
}

/**
 * The cards of both revisions, drawn hidden only to be measured as a held pane of each draws them, marked and settled
 * (`settledRow`), then gone:
 * `onMeasured` is called before the frame paints, so they are never painted nor seen by what reads the frame.
 */
function RevisionMeasure({
  graph,
  frame,
  hidden,
  onMeasured,
}: {
  graph: Graph
  frame: Frame
  hidden: Hidden
  onMeasured: (sizes: Map<string, Size>) => void
}) {
  const layer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = layer.current
    if (!element) return
    const sizes = new Map<string, Size>()
    for (const node of element.querySelectorAll<HTMLElement>('[data-gha-measure]')) {
      const id = node.dataset.ghaMeasure
      if (id === undefined) continue
      const known = sizes.get(id)
      // Rounded up from the fractional box (`offsetWidth` rounds to the nearest pixel): a card held at its measured size
      // never comes out narrower than its text, which would then wrap.
      const box = node.getBoundingClientRect()
      const width = Math.ceil(box.width),
        height = Math.ceil(box.height)
      sizes.set(id, known ? {width: Math.max(known.width, width), height: Math.max(known.height, height)} : {width, height})
    }
    onMeasured(sizes)
  }, [graph, frame, onMeasured])
  return (
    <DrawnContext value={undefined}>
      <div ref={layer} className="gha-measure" aria-hidden="true" inert>
        {revisions.map(side => (
          <HeldPane key={side} value={side}>
            {graph.nodes
              .flatMap(row =>
                row[side] === undefined
                  ? []
                  : [
                      {key: `${row.id}:marked`, row},
                      {key: `${row.id}:settled`, row: settledRow(row, side)},
                    ],
              )
              .map(({key, row}) => {
                const shown: Frame = {...frame, side, props: {...frame.props, pane: side}, hiddenNeeds: hidden[side]}
                return (
                  <ul key={key} className="gha-node" data-gha-measure={row.id}>
                    {revision(row, side).kind === 'trigger' ? <TriggerCard row={row} frame={shown} /> : <JobCard row={row} frame={shown} />}
                  </ul>
                )
              })}
          </HeldPane>
        ))}
      </div>
    </DrawnContext>
  )
}

/**
 * Each card's size in a staged comparison (the animation, and swipe's aligned panes), by row ID: the larger of its
 * Before and After cards' widths and heights, as a held pane of each draws it, so the layouts and every frame between
 * them keep one size per card. `measure` is drawn while the cards are measured (again when the graph changes or fonts
 * arrive); the last sizes of the same graph are kept meanwhile, so nothing is laid out again unless a size changed.
 */
export function useRevisionSizes(
  graph: Graph,
  frame: Frame,
  hidden: Hidden,
  active: boolean,
): {sizes: Map<string, Size> | undefined; measure: ReactNode} {
  const generation = useFontGeneration()
  const [measured, setMeasured] = useState<Measured>()
  const onMeasured = useCallback(
    (sizes: Map<string, Size>) =>
      setMeasured(previous => {
        if (previous?.graph !== graph || !sameSizes(previous.sizes, sizes)) return {graph, generation, sizes}
        return previous.generation === generation ? previous : {...previous, generation}
      }),
    [graph, generation],
  )
  const current = measured?.graph === graph ? measured : undefined
  const stale = current?.generation !== generation
  return {
    sizes: active ? current?.sizes : undefined,
    measure: active && stale ? <RevisionMeasure graph={graph} frame={frame} hidden={hidden} onMeasured={onMeasured} /> : null,
  }
}
