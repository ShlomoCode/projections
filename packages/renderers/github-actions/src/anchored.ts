// Where a staged arrow runs at one progress: between the middles of its cards' faces as they are drawn then.
import {followEndpoints, sBend, type Point, type Spline, type TransitionNode} from '@githubnext/projections-renderer-kit'
import type {Orientation} from './direction.js'
import {pixelTolerance} from './constants.js'

/** A drawn card's place and size, centred, in layout units. */
type Card = Pick<TransitionNode, 'x' | 'y' | 'width' | 'height'>

/** Where an arrow leaves its source and enters its target: the middles of the faces the flow crosses. */
export function attachments(source: Card, target: Card, orientation: Orientation): {start: Point; end: Point} {
  if (orientation === 'horizontal') {
    return {start: {x: source.x + source.width / 2, y: source.y}, end: {x: target.x - target.width / 2, y: target.y}}
  }
  return {start: {x: source.x, y: source.y + source.height / 2}, end: {x: target.x, y: target.y - target.height / 2}}
}

/** Whether `card` reaches into the box between `start` and `end`. */
function crosses(card: Card, start: Point, end: Point): boolean {
  const left = Math.min(start.x, end.x),
    right = Math.max(start.x, end.x),
    top = Math.min(start.y, end.y),
    bottom = Math.max(start.y, end.y)
  return (
    card.x + card.width / 2 > left + pixelTolerance &&
    card.x - card.width / 2 < right - pixelTolerance &&
    card.y + card.height / 2 > top + pixelTolerance &&
    card.y - card.height / 2 < bottom - pixelTolerance
  )
}

/**
 * An arrow's route at one progress, against the cards exactly as that frame draws them: from the middle of its
 * source's face to the middle of its target's, so no end ever slides along a card while it moves. Where no other card
 * lies between those two points it is one S (straight when they line up), whatever course the layouts it moves
 * between gave it; else the layout's course (`laid`, which runs round the cards between), its ends moved onto the
 * middles.
 */
export function anchoredRoute(laid: Spline, source: Card, target: Card, others: readonly Card[], orientation: Orientation): Spline {
  const {start, end} = attachments(source, target, orientation)
  const axis = orientation === 'horizontal' ? {x: 1, y: 0} : {x: 0, y: 1}
  const ahead = (end.x - start.x) * axis.x + (end.y - start.y) * axis.y > 0
  const clear = others.every(card => !crosses(card, start, end))
  const direct = ahead && clear ? sBend(start, end, axis) : undefined
  if (direct) return direct
  const first = laid[0],
    last = laid.at(-1)
  if (!first || !last) return [start, start, end, end]
  return followEndpoints(laid, {x: start.x - first.x, y: start.y - first.y}, {x: end.x - last.x, y: end.y - last.y})
}
