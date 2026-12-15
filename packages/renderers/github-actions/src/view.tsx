// The workflow as a graph, left to right as github.com draws a run where that fits the stage across at a readable size,
// else top to bottom: what starts it, then a column (or row) of jobs per stage of their `needs`, each card sized to what
// it holds and laid out by the kit's layered layout, with an arrow for every start and every need.
import {useMemo, useRef, useState, type CSSProperties} from 'react'
import {contentStart, focusStart, focusedIds, isChanged, type GraphFrame, type ScrollStart} from '@githubnext/projections-renderer-kit'
import {
  AbsentDomain,
  EmptyDomain,
  useCoveredPadding,
  useFitScale,
  useOpeningFloor,
  usePaintGate,
  useScrolledPadding,
  useStageZoom,
  useCapture,
  type RendererProps,
} from '@githubnext/projections-renderer-kit/react'
import type {Entity, Relationship} from '@githubnext/projections-schemas'
import {sideAbsent, type EntityChange, type SubjectPresence} from '@githubnext/projections-renderer-sdk/presentation'
import type {accepts} from './accepts.js'
import {revision, type Side} from './model.js'
import type {Frame} from './values.js'
import {TriggerCard} from './trigger.js'
import {JobCard} from './job.js'
import {Arrows, changedLinkEnds} from './arrows.js'
import {useCardSizes, useStagePadding, useStageWidth, type Style} from './stage.js'
import {direction} from './direction.js'
import {useGraph} from './graph.js'
import {useChooser, useLayouts} from './layouts.js'
import {comparisonSide} from '@githubnext/projections-renderer-sdk/crossover'
import {centredAcross, openingMargin} from './constants.js'
import {hiddenNeeds} from './scope.js'
import {useRevisionSizes} from './revision-sizes.js'
import {boxOf, StagedArrows, StagedCards, stagedBounds, stagedWidths, useStagedTransitions} from './staged.js'

/** What the projection describes, for a revision without it (`AbsentDomain`). */
export const subjectNoun = 'workflow'
/** `subjectNoun` as it starts a title: "Workflow not added yet". */
export const subjectLabel = 'Workflow'

/**
 * The side a staged frame without a card stands for: the one a change that adds or removes the workflow lacks it on,
 * whichever side its progress has crossed to; else the side it has crossed to.
 */
function cardlessSide(presence: SubjectPresence, side: Side): 'before' | 'after' {
  if (presence.change === 'added') return 'before'
  if (presence.change === 'removed' || side === 'after') return 'after'
  return 'before'
}

/**
 * The text floor a view zooms to: a staged comparison's is the diff's (`chosen`), whose cards hold the text of both
 * revisions, measured once, as its cards come and go with progress; none while it draws no card (a workflow not added
 * yet), so an empty stage opens fitted. Else its own cards' (`own`).
 */
function stagedFloor(staged: boolean, drawn: GraphFrame | undefined, chosen: number, own: number): number {
  if (!staged) return own
  return drawn?.nodes.length === 0 ? 0 : chosen
}

/** The text floor a view opens at: none where it opens `fitted`, so all of it is in view; else `floor`. */
function openingFloor(fitted: boolean, floor: number): number {
  return fitted ? 0 : floor
}

/**
 * A GitHub Actions workflow, left to right as github.com draws a run, or top to bottom where only that fits the stage
 * across at a readable size (`direction`): a start card for its events and filters, then a column (or row) of cards per
 * stage of the jobs' `needs`, so jobs nothing orders stack in one column (or line up in one row). A job card says what
 * it runs on, its timeout, condition, environment and the actions its steps use, and a matrix job lays its runs out as
 * a grid. In the diff, jobs, needs, events and runs that arrive are highlighted and those that leave are dashed; a
 * side-by-side pane draws its own revision, tinting what differs.
 */
export function WorkflowView(props: RendererProps<typeof accepts>) {
  const {model, comparing, diff} = props
  const side: Side = comparisonSide({comparing, diff, progress: props.progress})
  // The animation, and swipe's panes, which must line up card for card, draw the kit's staged transition: every card of
  // both revisions, each at one size, in the union's layers and order. Side by side lays each pane out on its own.
  const staged = comparing && !diff && (props.pane === undefined || props.comparisonMode === 'swipe')
  const drawnSide: Side = staged ? 'diff' : side
  const graph = useGraph(model, drawnSide, comparing)
  // A side of a comparison chooses the way it runs by its diff: both revisions' jobs and needs, as the diff draws them.
  const diffGraph = useGraph(model, comparing && side !== 'diff' ? 'diff' : side, comparing)
  const strength = (row: EntityChange<Entity> | EntityChange<Relationship>) =>
    !comparing || !isChanged(row) ? 0 : props.emphasis(row, row.id)
  const joined = useMemo(() => changedLinkEnds(graph.links, comparing), [graph, comparing])
  const scope = props.scope
  const hidden = useMemo(() => hiddenNeeds(scope, new Set(model.entities.map(row => row.id)), side), [scope, model, side])
  const hiddenBySide = useMemo(() => {
    const ids = new Set(model.entities.map(row => row.id))
    return {before: hiddenNeeds(scope, ids, 'before'), after: hiddenNeeds(scope, ids, 'after')}
  }, [scope, model])
  const frame: Frame = {props, side, comparing, strength, joined, hiddenNeeds: hidden}
  const canvas = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const cardSizes = useCardSizes(canvas, graph)
  const revisionSizes = useRevisionSizes(graph, frame, hiddenBySide, staged)
  const sizes = staged ? revisionSizes.sizes : cardSizes
  // The cards' text is the same whichever way they run, so its floor is known once they are measured.
  const ownFloor = useOpeningFloor(scroller, sizes)
  const chosen = useChooser(graph, diffGraph, sizes, ownFloor, frame)
  // A staged comparison chooses its way by its own transitions' widths: it lays out none of the panes' layouts.
  const laid = useLayouts(graph, sizes, drawnSide, staged ? undefined : chosen.chooser)
  const transitions = useStagedTransitions(staged && chosen.chooser !== undefined, model, props.schedule, graph, sizes)
  const stagePadding = useStagePadding()
  const stageWidth = useStageWidth(scroller, graph.nodes.length > 0)
  const chosenFloor = chosen.floor
  const widths = transitions ? stagedWidths(transitions) : laid?.widths
  const orientation = widths ? direction(widths, stageWidth, stagePadding.x, chosenFloor) : 'horizontal'
  const transition = transitions?.[orientation]
  const drawn = transition?.(props.progress)
  // A comparison a person views opens fitted, the whole workflow in view however small its text (zoom enlarges it); a
  // picture of it (`useCapture`) and one revision open at the readable floor and scroll.
  const capture = useCapture()
  const floor = openingFloor(comparing && !capture, stagedFloor(staged, drawn, chosenFloor, ownFloor))
  const ready = useMemo(() => {
    if (staged) {
      if (!transition) return undefined
      const boxes = transition.diff.nodes.map(node => ({...boxOf(node), id: node.id}))
      return {layout: undefined, boxes, bounds: stagedBounds(transition)}
    }
    if (!laid) return undefined
    const layout = laid.layouts[orientation]
    const boxes = [...layout.points].flatMap(([id, point]) => {
      const size = laid.sizes.get(id)
      return size ? [{id, x: point.x - size.width / 2, y: point.y - size.height / 2, ...size}] : []
    })
    return {layout, boxes, bounds: {width: layout.width, height: layout.height}}
  }, [staged, transition, laid, orientation])
  usePaintGate(ready !== undefined || !graph.nodes.length)
  const bounds = ready?.bounds
  const padding = useCoveredPadding(scroller, bounds, stagePadding)
  // Zoomed in, a content-sized stage grows to the drawn scale (see `FitOptions.drawnScale`).
  const [drawnScale, setDrawnScale] = useState(0)
  const fit = useFitScale(scroller, bounds, {padding, floor, drawnScale})
  const drawnPadding = useScrolledPadding(padding, drawnScale, fit.scale, bounds && {content: bounds.height, view: fit.height})
  // A view that opens at the text floor opens with no card cut at its edges (the kit's `contentStart`): left to right on
  // its top left corner, the first column in view and the top row too; top to bottom on its top row, centred across, as
  // the kit's graph canvas opens. Of the cards the host's focus request names (a job, or a need's two jobs) or a diff's
  // changes, where the view holds them all, else on the most of them, changed jobs first (`focusStart`); else of them all.
  const focus = props.focusRequest
  const start = useMemo((): ScrollStart => {
    if (!ready || !bounds) return {x: centredAcross, y: 0}
    const {boxes} = ready
    // A diff opens on its changes, unless the host names something to focus.
    const named = focusedIds(model, focus, side === 'diff')
    const cards =
      named &&
      new Set(
        [...named].flatMap(id => {
          const parts = graph.links.filter(link => link.row.id === id)
          return parts.length ? parts.flatMap(link => [link.from, link.to]) : [id]
        }),
      )
    const focused = cards ? boxes.filter(box => cards.has(box.id)) : []
    const area = {x: 0, y: 0, ...bounds}
    // On what it focuses, the most of it where it doesn't fit the view (a phone's view of jobs fanning out of a trigger):
    // the most of the jobs it names first (a diff's changed jobs), then of the jobs at the ends of the needs it names.
    const changed = focused.filter(box => named?.has(box.id))
    const align = orientation === 'horizontal' ? 'top-left' : 'centre'
    return focused.length
      ? focusStart({cards: focused, changed}, area, drawnPadding, openingMargin, align, orientation)
      : contentStart(boxes, area, drawnPadding, openingMargin, align)
  }, [ready, bounds, graph, drawnPadding, model, focus, side, orientation])
  const {zoom, scale} = useStageZoom(scroller, props.onAction, fit.scale, {floor, start})
  if (drawnScale !== scale) setDrawnScale(scale)
  // A side without the workflow file says the change adds or removes it: it isn't a workflow without jobs.
  const absentSide = comparing && side !== 'diff' ? side : undefined
  const absent = side !== 'diff' && sideAbsent(props.presence, absentSide)
  if (!graph.nodes.length) {
    if (absent) return <AbsentDomain presence={props.presence} side={absentSide} noun={subjectNoun} label={subjectLabel} />
    return <EmptyDomain title="No jobs">This revision of the workflow declares no jobs.</EmptyDomain>
  }
  // A staged frame with no card yet (or no longer) says the side it stands for lacks the workflow, over the stage, which
  // stays laid out for the cards that arrive (or left).
  const emptied = staged && drawn?.nodes.length === 0 ? cardlessSide(props.presence, side) : undefined
  const absentOver = emptied !== undefined && sideAbsent(props.presence, emptied)
  const rows = new Map(graph.nodes.map(row => [row.id, row]))
  const place = (id: string): CSSProperties => {
    const point = ready?.layout?.points.get(id)
    const size = sizes?.get(id)
    return point && size ? {left: point.x - size.width / 2, top: point.y - size.height / 2} : {left: 0, top: 0, visibility: 'hidden'}
  }
  const stage: Style = {'--gha-fit-top': `${drawnPadding.top}px`, '--gha-fit-bottom': `${drawnPadding.y}px`}
  return (
    <div className="gha-view" data-side={side}>
      {chosen.measure}
      {revisionSizes.measure}
      {absentOver && (
        <div className="gha-absent">
          <AbsentDomain presence={props.presence} side={emptied} noun={subjectNoun} label={subjectLabel} />
        </div>
      )}
      <div
        className="gha-scroll pk-dot-grid"
        ref={scroller}
        style={stage}
        data-projections-scroll="github-actions"
        role="region"
        aria-label="Scrollable workflow"
        tabIndex={0}
        data-zoom={zoom}
        data-orientation={orientation}
      >
        <div className="gha-zoom" style={bounds ? {width: bounds.width * scale, height: bounds.height * scale} : {}}>
          <div
            ref={canvas}
            className="gha-canvas"
            style={{
              ...(bounds ? {width: bounds.width, height: bounds.height} : {}),
              ...(scale === 1 ? {} : {transform: `scale(${scale})`}),
            }}
            data-scale={scale}
            data-projections-content=""
          >
            {drawn && bounds && (
              <>
                <StagedArrows drawn={drawn} width={bounds.width} height={bounds.height} orientation={orientation} strength={strength} />
                <StagedCards drawn={drawn} rows={rows} frame={frame} progress={props.progress} hidden={hiddenBySide} />
              </>
            )}
            {!staged && ready?.layout && laid && (
              <Arrows layout={ready.layout} sizes={laid.sizes} links={graph.links} side={side} strength={strength} />
            )}
            {!staged &&
              graph.nodes.map(row => (
                <ul key={row.id} className="gha-node" data-gha-node={row.id} style={place(row.id)}>
                  {revision(row, side).kind === 'trigger' ? <TriggerCard row={row} frame={frame} /> : <JobCard row={row} frame={frame} />}
                </ul>
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}
