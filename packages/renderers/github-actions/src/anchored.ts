// Where staged arrows run at one progress: between the middles of their cards' faces as they are drawn then, arrows
// drawn differently each on a port and a track of their own, as far apart as their colors differ.
import {followEndpoints, sBend, type Point, type Spline, type TransitionNode} from '@githubnext/projections-renderer-kit'
import type {Orientation} from './direction.js'
import {facePortSpacing, gapTrackSpacing, pixelTolerance} from './constants.js'

/** A drawn card's place and size, centred, in layout units. */
type Card = Pick<TransitionNode, 'x' | 'y' | 'width' | 'height'>

/** One arrow of a frame: its key, its cards, the course its layouts give it, and how it is drawn. */
export interface Course {
  key: string
  source: Card & {id: string}
  target: Card & {id: string}
  /** The layouts' course, which runs round the cards between its ends. */
  laid: Spline
  /**
   * How it is drawn: `unchanged`, or its change, whose hue it shows while its step emphasizes it. Arrows drawn alike
   * may share a port and a track; a change keeps its own whether its hue shows now or not, so highlighting moves nothing.
   */
  look: string
  /** How present it is, 0 to 1, as its cards bring it: how far it keeps from the arrows drawn otherwise. */
  presence: number
}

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

/** How an arrow's route is placed: its ends moved across their faces, and its crossing run moved along the flow. */
interface Placement {
  leave?: number
  enter?: number
  track?: number
}

/**
 * An arrow's route at one progress, against the cards exactly as that frame draws them: from the middle of its
 * source's face to the middle of its target's (moved across them by `placement`), so no end slides along a card while
 * it moves. Where no other card lies between those points it is one S (straight when they line up), whatever course
 * the layouts it moves between gave it; else the layouts' course (`laid`, which runs round the cards between), its
 * ends moved onto the middles.
 */
export function anchoredRoute(
  laid: Spline,
  source: Card,
  target: Card,
  others: readonly Card[],
  orientation: Orientation,
  placement: Placement = {},
): Spline {
  const middles = attachments(source, target, orientation)
  const axis = orientation === 'horizontal' ? {x: 1, y: 0} : {x: 0, y: 1}
  const across = {x: axis.y, y: axis.x}
  const moved = (point: Point, by = 0) => ({x: point.x + across.x * by, y: point.y + across.y * by})
  const start = moved(middles.start, placement.leave),
    end = moved(middles.end, placement.enter)
  const ahead = (end.x - start.x) * axis.x + (end.y - start.y) * axis.y > 0
  const clear = others.every(card => !crosses(card, start, end))
  const direct = ahead && clear ? sBend(start, end, axis, placement.track === undefined ? {} : {track: placement.track}) : undefined
  if (direct) return direct
  const first = laid[0],
    last = laid.at(-1)
  if (!first || !last) return [start, start, end, end]
  return followEndpoints(laid, {x: start.x - first.x, y: start.y - first.y}, {x: end.x - last.x, y: end.y - last.y})
}

/**
 * Offsets, centred on 0 and `spacing` apart, for the looks `items` are drawn in, ordered by `order` (where each look's
 * arrows go), each item taking its look's: none where they all look alike. They scale with how present the second
 * look is (each look as present as its most present arrow), so arrows part as one drawn otherwise arrives beside them
 * and meet again as it leaves, never jumping.
 */
function spread<T extends {look: string; presence: number}>(items: readonly T[], order: (item: T) => number, spacing: number) {
  const offsets = new Map<T, number>()
  const looks = new Map<string, number[]>()
  for (const item of items) looks.set(item.look, [...(looks.get(item.look) ?? []), order(item)])
  if (looks.size < 2) return offsets
  const present = [...looks.keys()]
    .map(look => Math.max(...items.filter(item => item.look === look).map(item => item.presence)))
    .toSorted((a, b) => b - a)
  const strength = present[1] ?? 0
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const ranked = [...looks].toSorted(([a, at], [b, bt]) => mean(at) - mean(bt) || a.localeCompare(b)).map(([look]) => look)
  for (const item of items) offsets.set(item, (ranked.indexOf(item.look) - (ranked.length - 1) / 2) * spacing * strength)
  return offsets
}

/** Groups `items` by `key`. */
function grouped<T>(items: readonly T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return [...groups.values()]
}

/**
 * Every arrow's route in one frame (`anchoredRoute`), by key: arrows drawn alike share a face's middle and a gap's
 * track, as one line; arrows drawn differently on one face leave or enter it apart, ordered by where they go, and cross
 * a gap on tracks of their own, so no line hides another drawn otherwise.
 */
export function stagedRoutes(courses: readonly Course[], cards: readonly Card[], orientation: Orientation): Map<string, Spline> {
  const across = orientation === 'horizontal' ? 'y' : 'x'
  const flow = orientation === 'horizontal' ? 'x' : 'y'
  const placements = new Map<Course, Placement>(courses.map(course => [course, {}]))
  const place = (offsets: Map<Course, number>, part: keyof Placement) => {
    for (const [course, offset] of offsets) {
      const placement = placements.get(course)
      if (placement) placement[part] = offset
    }
  }
  for (const face of grouped(courses, course => course.source.id)) {
    place(
      spread(face, course => course.target[across], facePortSpacing),
      'leave',
    )
  }
  for (const face of grouped(courses, course => course.target.id)) {
    place(
      spread(face, course => course.source[across], facePortSpacing),
      'enter',
    )
  }
  // A gap between stages: the arrows that enter cards starting at one place along the flow.
  const entry = (course: Course) => String(Math.round(attachments(course.source, course.target, orientation).end[flow]))
  for (const gap of grouped(courses, entry)) {
    place(
      spread(gap, course => course.source[across], gapTrackSpacing),
      'track',
    )
  }
  return new Map(
    courses.map(course => [
      course.key,
      anchoredRoute(
        course.laid,
        course.source,
        course.target,
        cards.filter(card => card !== course.source && card !== course.target),
        orientation,
        placements.get(course),
      ),
    ]),
  )
}
