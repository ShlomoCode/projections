/*
 * Square routes: runs across and along the page joined by turns, as the kit draws an orthogonal course (`smoothRoute`,
 * its jogs one clean S each, or `roundedSpline`, its corners quarter turns), read back as the corners of that course.
 * A move carries such a route by its corners and draws every frame between the kit's standard way (`squareSpline`),
 * so a run stays a run and a turn a quarter turn: no blend of its curves ever cuts a corner into a diagonal.
 */
import type {Point} from '../edge-arrows.js'
import {roundedSpline} from '../layout/geometry.js'
import type {Spline} from '../splines.js'
import {smoothRoute} from './smooth.js'
import {axisOf, courseOf, draws, unit} from './course.js'
import {endsWithLeadIn, squareSpline} from './square-drawing.js'
import {noteDrawnSquare} from './drawn-square.js'
import {arrowHeadReach} from '../arrowhead.js'
import {cornerFidelity, freeEndRuns, positionTolerance, routeRadius} from '../constants.js'

/** A square route as its course: the corners it rounds (its start and end first and last), and how the kit draws them. */
export interface SquareRoute {
  /** Its start, where each pair of runs meets (a jog's two corners), and its end; runs alternate across and along. */
  corners: readonly Point[]
  /**
   * Draws a course with these corners the kit's standard way (`squareSpline`), with an arrowhead's lead-in where this
   * route has one: how a moving route is drawn in every frame between where it rests.
   */
  draw: (corners: readonly Point[]) => Spline
  /** Which of the kit's drawings (`smoothRoute` or `roundedSpline`) draws the route itself at rest. */
  drawing: string
}

/** The way a course's first run heads, as `smoothRoute`'s axis: along it, every later run along the axis goes forward. */
const firstHeading = (corners: readonly Point[]): Point | undefined => {
  const [start, next] = corners
  return start && next ? unit(start, next) : undefined
}

/** Each way the kit draws an orthogonal course, by name: as its routes are laid out, and as boxes' arrows are. */
const drawings: Record<string, (corners: readonly Point[]) => Spline | undefined> = {
  smooth: corners => {
    const axis = firstHeading(corners)
    return axis && axisOf(axis) ? smoothRoute(corners, axis) : undefined
  },
  'smooth-unled': corners => {
    const axis = firstHeading(corners)
    return axis && axisOf(axis) ? smoothRoute(corners, axis, {lead: false}) : undefined
  },
  rounded: corners => roundedSpline(corners),
  // A frame of a move, drawn the standard way, and copied (moved with the view, say).
  standard: corners => squareSpline(corners, true),
  'standard-unled': corners => squareSpline(corners, false),
}

export {isDrawnSquare} from './drawn-square.js'

const known = new WeakMap<Spline, SquareRoute | null>()

/**
 * A route as its square course (see `SquareRoute`), when it is one the kit draws that way: its corners read back from
 * its segments, and the first of the kit's drawings of them that draws the route itself, both ways within
 * `cornerFidelity`. Undefined for any other route, such as a flowing curve. Worked out once per route.
 */
export function squareRoute(route: Spline): SquareRoute | undefined {
  if (!known.has(route)) known.set(route, readSquare(route) ?? null)
  return known.get(route) ?? undefined
}

/** Whether two chains are the same, point for point, within `cornerFidelity`: the drawing a route was made with. */
const sameSpline = (a: Spline, b: Spline) =>
  a.length === b.length &&
  a.every((point, index) => {
    const other = b[index]
    return other !== undefined && Math.abs(point.x - other.x) <= cornerFidelity && Math.abs(point.y - other.y) <= cornerFidelity
  })

function readSquare(route: Spline): SquareRoute | undefined {
  const corners = courseOf(route)
  if (!corners || corners.length < 2) return undefined
  for (const [drawing, drawOf] of Object.entries(drawings)) {
    const drawn = drawOf(corners)
    if (!drawn || !(sameSpline(drawn, route) || (draws(drawn, route) && draws(route, drawn)))) continue
    const lead = endsWithLeadIn(route)
    const square: SquareRoute = {
      corners,
      drawing,
      // Every frame is drawn the standard way, and read back as its course without measuring it again.
      draw: moved => {
        const frame = squareSpline(moved, lead)
        noteDrawnSquare(frame)
        known.set(frame, {...square, corners: moved})
        return frame
      },
    }
    return square
  }
  return undefined
}

const shifted = (point: Point, by: Point): Point => ({x: point.x + by.x, y: point.y + by.y})

/**
 * A square route carried with its cards, `source` and `target` away from where it was drawn: every run moves square to
 * itself, the first with its source and the last with its target and those between by their place along the course, so
 * every corner stays where its two runs meet and the route stays square, attached to both cards. A course of one
 * straight run whose ends move apart across it jogs halfway along.
 */
export function carrySquare(square: SquareRoute, source: Point, target: Point): Spline {
  const corners = [...square.corners]
  const [start, end] = [corners[0], corners.at(-1)]
  if (!start || !end) return square.draw(corners)
  const first = axisOf(unit(start, corners[1] ?? end) ?? {x: 0, y: 0})
  if (!first) return square.draw(corners.map((corner, index) => shifted(corner, index ? target : source)))
  if (corners.length === 2) {
    const apart = first === 'y' ? Math.abs(source.x - target.x) : Math.abs(source.y - target.y)
    const middle = {x: (start.x + end.x) / 2, y: (start.y + end.y) / 2}
    if (apart > positionTolerance) corners.splice(1, 0, middle, middle)
  }
  const runs = corners.length - 1
  // How far each run moves: the first with the source, the last with the target, those between by their place.
  const shiftOf = (run: number): Point => {
    const share = runs > 1 ? run / (runs - 1) : 0
    return {x: source.x + (target.x - source.x) * share, y: source.y + (target.y - source.y) * share}
  }
  // Runs alternate across and along from the first: a run along the page (`y`) moves across, and one across moves down.
  const runsAlong = (run: number) => (run % 2 === 0) === (first === 'y')
  const moved = corners.map((corner, index) => {
    if (index === 0) return shifted(corner, source)
    if (index === runs) return shifted(corner, target)
    // A corner sits where the run before it and the run after it meet: each moves it square to itself.
    const [upright, level] = runsAlong(index - 1) ? [index - 1, index] : [index, index - 1]
    return {x: corner.x + shiftOf(upright).x, y: corner.y + shiftOf(level).y}
  })
  // The runs at the ends keep their way: one carried past its card's face would leave or reach it through the card.
  const axisOfLeg = (leg: number) => (runsAlong(leg) ? 'y' : 'x')
  keepWay(moved, corners, {leg: 0, axis: axisOfLeg(0), least: routeRadius})
  keepWay(moved, corners, {leg: runs - 1, axis: axisOfLeg(runs - 1), least: routeRadius + arrowHeadReach})
  return square.draw(moved)
}

/**
 * Keeps the run `leg` of a carried course (`moved`, its corners as drawn before, `corners`) heading the way it did, at
 * least `least` long (or as long as it was, if shorter), by moving the run beside it along `axis`: so a route never
 * leaves or reaches a card through it. The first run moves the second; the last moves the one before it. A course of
 * fewer than three runs has no run beside an end free to move.
 */
function keepWay(moved: Point[], corners: readonly Point[], {leg, axis, least}: {leg: number; axis: 'x' | 'y'; least: number}) {
  const runs = moved.length - 1
  if (runs < freeEndRuns) return
  const atEnd = leg === 0 ? 0 : runs
  const [end, inner] = [corners[atEnd], corners[leg === 0 ? 1 : runs - 1]]
  const [endNow, innerNow] = [moved[atEnd], moved[leg === 0 ? 1 : runs - 1]]
  if (!end || !inner || !endNow || !innerNow) return
  const way = Math.sign(inner[axis] - end[axis])
  const room = Math.min(Math.abs(inner[axis] - end[axis]), least)
  if (!way || (innerNow[axis] - endNow[axis]) * way >= room) return
  const kept = endNow[axis] + way * room
  // The run beside the end: its two corners share this coordinate.
  for (const index of leg === 0 ? [1, 2] : [runs - 1, runs - 2]) {
    const point = moved[index]
    if (point) moved[index] = {...point, [axis]: kept}
  }
}
