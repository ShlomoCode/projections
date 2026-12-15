// The staged comparison: the workflow moving from Before to After as one pure function of progress, laid out by the
// kit's graph transition (removals, then reflow, then arrivals), each card at one size and its arrows on the same clock.
import {useEffect, useState} from 'react'
import {
  arrowEnding,
  classifyChange,
  createGraphTransition,
  crossedCards,
  easeWithin,
  isChanged,
  isDrawn,
  routeMark,
  splinePath,
  type ComparisonModel,
  type GraphFrame,
  type GraphTransition,
  type RouteObstacle,
  type ScheduledStep,
  type TransitionNode,
} from '@githubnext/projections-renderer-kit'
import {HeldPane} from '@githubnext/projections-renderer-kit/react'
import type {Entity, Relationship} from '@githubnext/projections-schemas'
import type {EntityChange} from '@githubnext/projections-renderer-sdk/presentation'
import {showsAfter} from '@githubnext/projections-renderer-sdk/crossover'
import {revision} from './model.js'
import type {Frame} from './values.js'
import {TriggerCard} from './trigger.js'
import {JobCard} from './job.js'
import type {Size, Style} from './stage.js'
import type {Graph} from './graph.js'
import type {Orientation} from './direction.js'
import {stagedRoutes} from './anchored.js'
import {crossfadeEnd, crossfadeStart, endedRoutePoints, swapPoint} from './constants.js'

interface Laid {
  transitions: Record<Orientation, GraphTransition>
  model: ComparisonModel
  schedule: readonly ScheduledStep[]
  graph: Graph
  sizes: Map<string, Size>
}

/**
 * The comparison's staged transitions (the kit's `createGraphTransition`), laid out both ways once its cards are
 * measured, so a stage that turns (narrowed past the readable width, or a page that grows to its content) draws the
 * other way at once rather than nothing while it is laid out: every job in the layer of its longest chain of needs, as
 * the side-by-side panes lay them out, each its own card with its own arrows, at the size `sizes` gives it in every
 * layout. Undefined while they are laid out, or when `active` is false; only those laid out for this graph and these
 * sizes are returned, so a new graph never draws with the last one's places.
 */
export function useStagedTransitions(
  active: boolean,
  model: ComparisonModel,
  schedule: readonly ScheduledStep[],
  graph: Graph,
  sizes: Map<string, Size> | undefined,
): Record<Orientation, GraphTransition> | undefined {
  const [laid, setLaid] = useState<Laid>()
  useEffect(() => {
    if (!active || sizes?.size !== graph.nodes.length) return undefined
    let live = true
    const widths = new Map([...sizes].map(([id, size]) => [id, size.width]))
    const heights = new Map([...sizes].map(([id, size]) => [id, size.height]))
    const include = new Set(graph.nodes.map(row => row.id))
    const layOut = (way: Orientation) =>
      createGraphTransition(model, schedule, {orientation: way, include, widths, heights, layering: 'depth', blocks: false, columns: false})
    void Promise.all([layOut('horizontal'), layOut('vertical')]).then(([horizontal, vertical]) => {
      if (live) setLaid({transitions: {horizontal, vertical}, model, schedule, graph, sizes})
    })
    return () => {
      live = false
    }
  }, [active, model, schedule, graph, sizes])
  // A schedule for the other direction (`DirectionLatch`) mirrors the same frames: the last one draws while it is laid out.
  const current = laid?.model === model && laid.graph === graph && laid.sizes === sizes
  return active && current ? laid.transitions : undefined
}

/** How wide the workflow draws each way, as its union of both revisions lays it out: what the way it runs is chosen by. */
export function stagedWidths(transitions: Record<Orientation, GraphTransition>): Record<Orientation, number> {
  return {horizontal: transitions.horizontal.diff.width, vertical: transitions.vertical.diff.width}
}

/** The drawing's size across every layout the transition moves between, so the view never zooms while it plays. */
export function stagedBounds(transition: GraphTransition): {width: number; height: number} {
  return {
    width: Math.max(...transition.layouts.map(layout => layout.width)),
    height: Math.max(...transition.layouts.map(layout => layout.height)),
  }
}

/** The revision a card draws at a moment, and how visible its content is in its frame (1 but while it swaps). */
interface Shown {
  side: 'before' | 'after'
  content: number
}

/**
 * The revision a card draws at `progress`: an arriving or leaving job its one revision; an unchanged one the revision
 * the comparison has crossed to (they read alike); a changed one its Before card until its own step is under way, then
 * its After card. A changed card swaps in place: its Before content fades out of the card, then its After content fades
 * in, so the two revisions' text never overlap, while the card's frame and status stay.
 */
export function shownRevision(row: EntityChange<Entity>, local: number, progress: number): Shown {
  if (row.before === undefined) return {side: 'after', content: 1}
  if (row.after === undefined) return {side: 'before', content: 1}
  if (!isChanged(row)) return {side: showsAfter(progress) ? 'after' : 'before', content: 1}
  const mix = easeWithin(local, crossfadeStart, crossfadeEnd)
  if (mix < swapPoint) return {side: 'before', content: 1 - mix / swapPoint}
  return {side: 'after', content: (mix - swapPoint) / (1 - swapPoint)}
}

/**
 * A row as an unchanged comparison presents its revision on `side`: what a card draws while its change isn't emphasized
 * (before its step, at either end), so it reads exactly as it would with nothing to compare, with no mark of the change.
 */
export function settledRow(row: EntityChange<Entity>, side: 'before' | 'after'): EntityChange<Entity> {
  const item = revision(row, side)
  return {id: row.id, status: 'unchanged', before: item, after: item}
}

/** A card's box in the drawing, from its centre. */
export const boxOf = (node: Pick<TransitionNode, 'x' | 'y' | 'width' | 'height'>) => ({
  x: node.x - node.width / 2,
  y: node.y - node.height / 2,
  width: node.width,
  height: node.height,
})

/**
 * The cards of one frame of the transition, each at its place and size, as present as the frame has it: a card drawn
 * as a held pane of the revision it shows (`shownRevision`), so its values read as that side's, tinted while its step
 * emphasizes them, and otherwise as that revision alone (`settledRow`). `hidden` counts each side's hidden needs (`hiddenNeeds`).
 */
export function StagedCards({
  drawn,
  rows,
  frame,
  progress,
  hidden,
}: {
  drawn: GraphFrame
  rows: ReadonlyMap<string, EntityChange<Entity>>
  frame: Frame
  progress: number
  hidden: Record<'before' | 'after', ReadonlyMap<string, number>>
}) {
  return drawn.nodes.map(node => {
    const row = rows.get(node.id)
    if (!row) return null
    const box = boxOf(node)
    const {side, content} = shownRevision(row, node.local, progress)
    const style: Style = {
      left: box.x,
      top: box.y,
      width: box.width,
      height: box.height,
      ...(node.opacity < 1 ? {opacity: node.opacity} : {}),
      ...(content < 1 ? {'--gha-content': content} : {}),
    }
    const shown: Frame = {...frame, side, props: {...frame.props, pane: side}, hiddenNeeds: hidden[side]}
    // A change is marked only while its step emphasizes it: otherwise the card reads as its revision alone.
    const drawnRow = frame.strength(row) > 0 ? row : settledRow(row, side)
    return (
      <ul key={node.id} className="gha-node" data-gha-node={node.id} data-gha-staged="" style={style}>
        <HeldPane value={side}>
          {revision(row, side).kind === 'trigger' ? <TriggerCard row={drawnRow} frame={shown} /> : <JobCard row={drawnRow} frame={shown} />}
        </HeldPane>
      </ul>
    )
  })
}

/**
 * The arrows of one frame of the transition, under the cards: each from the middle of its source's face to the middle
 * of its target's as the frame draws them (`anchoredRoute`), its head on the card it reaches, as present as the cards that bring it, in its change's hue while its step emphasizes it.
 */
export function StagedArrows({
  drawn,
  width,
  height,
  orientation,
  strength,
}: {
  drawn: GraphFrame
  width: number
  height: number
  orientation: Orientation
  strength: (row: EntityChange<Relationship>) => number
}) {
  const nodes = new Map(drawn.nodes.map(node => [node.id, node]))
  const cards: RouteObstacle[] = drawn.nodes.map(node => ({id: node.id, x: node.x, y: node.y, width: node.width, height: node.height}))
  // How each arrow is drawn now (its hue while its step emphasizes it, else plain), and how it is routed: by its change.
  const shown = drawn.edges.flatMap(edge => {
    const source = nodes.get(edge.fromId),
      target = nodes.get(edge.toId)
    if (!source || !target || edge.points.length < endedRoutePoints) return []
    const emphasis = strength(edge)
    const change = isChanged(edge) && isDrawn(emphasis) ? classifyChange(edge) : undefined
    const look = isChanged(edge) ? classifyChange(edge) : 'unchanged'
    return [{edge, emphasis, change, course: {key: edge.key, source, target, laid: edge.points, look, presence: edge.opacity}}]
  })
  const routes = stagedRoutes(
    shown.map(({course}) => course),
    drawn.nodes,
    orientation,
  )
  return (
    <svg className="gha-arrows" width={width} height={height} aria-hidden="true">
      {shown.map(({edge, emphasis, change, course}) => {
        const route = routes.get(edge.key) ?? edge.points
        const ending = arrowEnding(route, boxOf(course.target))
        const style: Style = {'--emphasis': emphasis}
        return (
          <g
            key={edge.key}
            className="gha-arrow"
            data-entity-id={edge.id}
            data-from={edge.fromId}
            data-to={edge.toId}
            data-kind={(edge.after ?? edge.before)?.kind}
            {...routeMark(crossedCards(route, cards, [edge.fromId, edge.toId]))}
            {...(change !== undefined && change !== 'unchanged' ? {'data-change': change} : {})}
            {...(edge.opacity < 1 ? {opacity: edge.opacity} : {})}
            style={style}
          >
            <path className="gha-arrow-shaft" data-projections-edge="line" d={splinePath(ending.shaft)} />
            <path className="gha-arrow-head" data-projections-edge="fill" d={ending.head} />
          </g>
        )
      })}
    </svg>
  )
}
