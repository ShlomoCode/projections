// The shape of each routed link, read from its path data: straight runs across or along the page joined by quarter turns.
import type {RouteShape} from '../types.js'
import {halfTurnDegrees, routeShapeLimits} from './route-craft/constants.js'
import {distance, pathCubics, type Cubic, type Point} from './route-shape/path.js'
export {pathCubics} from './route-shape/path.js'

/** One stretch of a route as drafted: a straight run, or a turn with its radius, how far it turns and whether it is round. */
type Stretch =
  | {kind: 'straight'; from: Point; to: Point; length: number}
  | {kind: 'turn'; from: Point; to: Point; radius: number; degrees: number; quarter: boolean; cubic: Cubic}

/** How far a handle lies off the line between a cubic's ends. */
function offLine(point: Point, a: Point, b: Point): number {
  const length = distance(a, b)
  return length ? Math.abs((point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x)) / length : distance(point, a)
}

/** Whether a direction runs across or along the page, within the limit's angle. */
function squareToPage(from: Point, to: Point): boolean {
  const dx = Math.abs(to.x - from.x),
    dy = Math.abs(to.y - from.y)
  const off = Math.min(dx, dy)
  // Off square by too little to see (a sliver across a sub-pixel offset), or by a small enough angle.
  return off <= routeShapeLimits.unseen || off <= Math.max(dx, dy) * Math.tan((routeShapeLimits.squareDegrees * Math.PI) / halfTurnDegrees)
}

/** The direction a cubic leaves `end` along: its first handle that isn't on the end. */
function tangent(end: Point, ...handles: Point[]): Point {
  return handles.find(point => distance(point, end) > routeShapeLimits.tolerance) ?? end
}

/** A cubic as a stretch: straight when its handles lie on its chord, else a turn, measured from its end tangents. */
function stretchOf([p0, p1, p2, p3]: Cubic): Stretch | undefined {
  const chord = distance(p0, p3)
  if (chord < routeShapeLimits.tolerance) return undefined
  if (offLine(p1, p0, p3) < routeShapeLimits.tolerance && offLine(p2, p0, p3) < routeShapeLimits.tolerance) {
    return {kind: 'straight', from: p0, to: p3, length: chord}
  }
  const leaving = tangent(p0, p1, p2, p3),
    arriving = tangent(p3, p2, p1, p0)
  const d0 = {x: leaving.x - p0.x, y: leaving.y - p0.y},
    d1 = {x: p3.x - arriving.x, y: p3.y - arriving.y}
  const cos = (d0.x * d1.x + d0.y * d1.y) / (Math.hypot(d0.x, d0.y) * Math.hypot(d1.x, d1.y) || 1)
  const degrees = (Math.acos(Math.max(-1, Math.min(1, cos))) * halfTurnDegrees) / Math.PI
  // A quarter circle leaves square to the page and arrives square to it the other way, as far across as along, its
  // handles reaching their share of its radius. Read from its ends and handles, so a turn of a fraction of a unit,
  // whose handles' rounding hides its angle, reads as what it is.
  const dx = Math.abs(p3.x - p0.x),
    dy = Math.abs(p3.y - p0.y)
  const radius = (dx + dy) / 2
  const horizontal = (a: Point, b: Point) => Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
  const handles = [distance(p0, p1), distance(p2, p3)]
  const quarter =
    squareToPage(p0, leaving) &&
    squareToPage(arriving, p3) &&
    horizontal(p0, leaving) !== horizontal(arriving, p3) &&
    Math.abs(dx - dy) <= routeShapeLimits.radius &&
    handles.every(handle => Math.abs(handle - radius * routeShapeLimits.quarterHandle) <= routeShapeLimits.radius)
  return {kind: 'turn', from: p0, to: p3, radius, degrees, quarter, cubic: [p0, p1, p2, p3]}
}

/** The unit vector from `a` toward `b`. */
function unit(a: Point, b: Point): Point {
  const length = distance(a, b) || 1
  return {x: (b.x - a.x) / length, y: (b.y - a.y) / length}
}

/** One bend of a brief S, measured from the end where it runs square to the page (`square`, a unit vector along it). */
interface Bend {
  radius: number
  degrees: number
  circular: boolean
}

/**
 * A bend from `square` (a unit vector square to the page at one of its ends) as a circular arc: its radius and angle
 * from its chord (a circle tangent to `square` there), and whether its handles reach what a circular arc's do.
 */
function bendOf(turn: Extract<Stretch, {kind: 'turn'}>, square: Point): Bend {
  const [p0, p1, p2, p3] = turn.cubic
  const chord = {x: p3.x - p0.x, y: p3.y - p0.y}
  const along = Math.abs(chord.x * square.x + chord.y * square.y),
    across = Math.abs(chord.x * square.y - chord.y * square.x)
  const radius = across > 0 ? (along * along + across * across) / (2 * across) : Infinity
  const angle = 2 * Math.atan2(across, along)
  const reach = routeShapeLimits.arcHandle(angle) * radius
  const leeway = Math.max(routeShapeLimits.radius, reach * routeShapeLimits.briefLeeway)
  const circular = [distance(p0, p1), distance(p2, p3)].every(handle => Math.abs(handle - reach) <= leeway)
  return {radius, degrees: (angle * halfTurnDegrees) / Math.PI, circular}
}

/** A brief S found among a route's stretches: the stretches it spans, and whether it keeps within a brief S's bounds. */
interface Brief {
  /** The index of its first bend and of its last. */
  first: number
  last: number
  /** How far it shifts across and reaches along, and its slant's length, rounded; set only where it isn't brief. */
  swoop?: {shift: number; extent: number; slant: number}
}

/**
 * The brief S starting at `index`, if one does: a bend leaving square to the page and turning less than a quarter, a
 * straight slant (or none, and at any angle), and a bend of the same radius and angle back to the same direction. It keeps within a
 * brief S's bounds (the kit's `briefSpline`) when it shifts less than two standard turns, its bends are no wider than
 * a standard turn, its slant is at most `briefSlant` and it reaches no further along than two standard turns.
 */
function briefAt(parts: readonly Stretch[], index: number): Brief | undefined {
  const first = parts[index]
  if (first?.kind !== 'turn' || first.quarter) return undefined
  const [p0, p1] = first.cubic
  const leaving = unit(p0, p1)
  if (!squareToPage(p0, p1)) return undefined
  // Its slant, if any: a straight piece between the bends, read whatever its angle (a slant across less than
  // `routeShapeLimits.unseen`, as a bend's room-limited S draws, reads as square to the page).
  const middle = parts[index + 1]
  const slanted = middle?.kind === 'straight'
  const last = index + (slanted ? 2 : 1)
  const second = parts[last]
  if (second?.kind !== 'turn' || second.quarter) return undefined
  const [, , q2, q3] = second.cubic
  if (!squareToPage(q2, q3)) return undefined
  const arriving = unit(q2, q3)
  // The S runs on the way it came: an S, not a U or a turn.
  if (leaving.x * arriving.x + leaving.y * arriving.y < Math.cos((routeShapeLimits.degrees * Math.PI) / halfTurnDegrees)) return undefined
  const a = bendOf(first, leaving),
    b = bendOf(second, arriving)
  const {standardRadius, radius: leeway, degrees, briefLeeway, briefSlant} = routeShapeLimits
  const alike =
    a.circular &&
    b.circular &&
    Math.abs(a.degrees - b.degrees) <= Math.max(degrees, a.degrees * briefLeeway) &&
    Math.abs(a.radius - b.radius) <= Math.max(leeway, a.radius * briefLeeway)
  if (!alike || a.degrees >= halfTurnDegrees / 2) return undefined
  const span = {x: second.to.x - first.from.x, y: second.to.y - first.from.y}
  const extent = Math.abs(span.x * leaving.x + span.y * leaving.y),
    shift = Math.abs(span.x * leaving.y - span.y * leaving.x)
  const slant = slanted ? middle.length : 0
  const brief =
    shift < 2 * standardRadius &&
    Math.min(a.radius, b.radius) <= standardRadius + Math.max(leeway, standardRadius * briefLeeway) &&
    slant <= briefSlant &&
    extent <= 2 * standardRadius + leeway
  const round = (value: number) => Math.round(value * routeShapeLimits.precision) / routeShapeLimits.precision
  return brief ? {first: index, last} : {first: index, last, swoop: {shift: round(shift), extent: round(extent), slant: round(slant)}}
}

/** The direction a piece leaves its start along, or arrives at its end along, and how far apart the points that settle it are. */
interface Heading {
  direction: Point
  length: number
}

/** The way a piece leaves its start: a turn's first handle off it, or a straight piece's other end. */
function leavingOf(part: Stretch): Heading {
  const toward = part.kind === 'turn' ? tangent(part.from, part.cubic[1], part.cubic[2], part.to) : part.to
  return {direction: unit(part.from, toward), length: distance(part.from, toward)}
}

/** The way a piece arrives at its end: a turn's last handle off it, or a straight piece's other end. */
function arrivingOf(part: Stretch): Heading {
  const from = part.kind === 'turn' ? tangent(part.to, part.cubic[2], part.cubic[1], part.from) : part.from
  return {direction: unit(from, part.to), length: distance(from, part.to)}
}

/** How far a direction read between two points `length` apart may be off, in degrees: their rounding, across it. */
const uncertainty = (length: number) => (Math.atan2(routeShapeLimits.tolerance, length) * halfTurnDegrees) / Math.PI

/**
 * Whether two headings are one way, within `routeShapeLimits.degrees` and what rounding hides of each (a sliver's
 * direction is barely known).
 */
function oneWay(a: Heading, b: Heading): boolean {
  const allowed = Math.min(routeShapeLimits.degrees + uncertainty(a.length) + uncertainty(b.length), halfTurnDegrees)
  return a.direction.x * b.direction.x + a.direction.y * b.direction.y >= Math.cos((allowed * Math.PI) / halfTurnDegrees)
}

/** Whether the route heads on the same way across the join from `a` to `b`: the tangent arriving and the one leaving. */
const sameWay = (a: Stretch, b: Stretch) => oneWay(arrivingOf(a), leavingOf(b))

/**
 * The last piece of an unseen jog starting at `index`, if one does: pieces that shift the route less than
 * `routeShapeLimits.unseenJog` across the way it runs into them (as the piece before arrives, or at the route's start
 * as the first leaves, square to the page), reaching no further along than two standard turns, and back onto
 * that way (or to the route's end). Path data rounded to hundredths draws a brief S that small as short straight
 * pieces, so their angles say nothing about its shape.
 */
function unseenJogAt(parts: readonly Stretch[], index: number): number | undefined {
  const before = parts[index - 1],
    start = parts[index]
  if (!start) return undefined
  const {standardRadius, radius: leeway, unseenJog, degrees} = routeShapeLimits
  // Whether a heading runs along `axis`, by no more than the angle two runs that are one may differ by.
  const along = (axis: Point, heading: Heading) =>
    axis.x * heading.direction.x + axis.y * heading.direction.y >= Math.cos((degrees * Math.PI) / halfTurnDegrees)
  for (let last = index; last < parts.length; last++) {
    const next = parts[last + 1]
    // At the route's start, the way across or along the page its first piece leaves nearest.
    const into = before ? arrivingOf(before) : leavingOf(start)
    if (before && !squareToPage({x: 0, y: 0}, into.direction)) return undefined
    const axis = pageAxis(into.direction)
    const span = {x: parts[last]!.to.x - start.from.x, y: parts[last]!.to.y - start.from.y}
    const reach = span.x * axis.x + span.y * axis.y,
      across = Math.abs(span.x * axis.y - span.y * axis.x)
    if (reach > 2 * standardRadius + leeway || across >= unseenJog) return undefined
    if (next && !along(axis, leavingOf(next))) continue
    // A jog: some piece in it doesn't run on along the page.
    const jogs = parts.slice(index, last + 1).some(part => part.kind === 'turn' || !along(axis, leavingOf(part)))
    return reach > 0 && jogs ? last : undefined
  }
  return undefined
}

/** The way across or along the page nearest a direction (a unit vector). */
function pageAxis(direction: Point): Point {
  return Math.abs(direction.x) >= Math.abs(direction.y) ? {x: Math.sign(direction.x), y: 0} : {x: 0, y: Math.sign(direction.y)}
}

/**
 * How a route's path data breaks the kit's shape: every straight run across or along the page (horizontal or
 * vertical), every turn a quarter circle of `routeShapeLimits.standardRadius`, and a smaller turn only where it uses up
 * a short leg: it meets another turn directly (or a brief S, or an unseen jog), the route's start, or the straight
 * lead-in into its arrowhead (at most `routeShapeLimits.leadIn`). A join where the route changes direction (the
 * tangents either side of it differ) is a kink. The exceptions are a brief S (`briefAt`): a sideways shift of less than
 * two standard turns drawn as two matching bends and a short slant, reaching no further along than two standard turns
 * (one that reaches further, or slants longer, is a swoop); and a jog too small for path data to draw (`unseenJogAt`).
 * Undefined when it breaks nothing, or its data isn't read (see `pathCubics`).
 */
export function routeShapeOf(id: string, d: string): RouteShape | undefined {
  const cubics = pathCubics(d)
  if (!cubics) return undefined
  const parts = cubics.flatMap(cubic => stretchOf(cubic) ?? [])
  const report: RouteShape = {id}
  const diagonal: number[] = [],
    curves: {degrees: number; radius: number}[] = [],
    radii: number[] = [],
    swoops: {shift: number; extent: number; slant: number}[] = []
  // The brief S's and unseen jogs, by their first piece: their last, and how a brief one swoops.
  const jogs = new Map<number, {last: number; swoop?: Brief['swoop']; unseen: boolean}>()
  for (let index = 0; index < parts.length; index++) {
    const brief = briefAt(parts, index)
    const last = brief?.last ?? unseenJogAt(parts, index)
    if (last === undefined) continue
    jogs.set(index, {last, unseen: !brief, ...(brief?.swoop ? {swoop: brief.swoop} : {})})
    index = last
  }
  const jogging = new Set([...jogs].flatMap(([first, {last}]) => parts.slice(first, last + 1).map((_, offset) => first + offset)))
  // The joins (by the index of the piece before them) at and in an unseen jog, which aren't read for kinks.
  const unseen = new Set<number>()
  for (const [first, jog] of jogs) for (let join = Math.max(first - 1, 0); jog.unseen && join <= jog.last; join++) unseen.add(join)
  const round = (value: number) => Math.round(value * routeShapeLimits.precision) / routeShapeLimits.precision
  const {standardRadius, radius: leeway, leadIn} = routeShapeLimits
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    if (!part) continue
    const jog = jogs.get(index)
    if (jog) {
      if (jog.swoop) swoops.push(jog.swoop)
      index = jog.last
      continue
    }
    if (part.kind === 'straight') {
      if (!squareToPage(part.from, part.to)) diagonal.push(round(part.length))
      continue
    }
    if (!part.quarter) {
      curves.push({degrees: round(part.degrees), radius: round(part.radius)})
      continue
    }
    if (part.radius > standardRadius + leeway) radii.push(round(part.radius))
    if (part.radius >= standardRadius - leeway) continue
    const bends = (at: number) => parts[at]?.kind === 'turn' || jogging.has(at)
    const meetsTurn = bends(beside(parts, index, -1)) || bends(beside(parts, index, 1))
    const after = parts[index + 1]
    const meetsLead = after?.kind === 'straight' && index + 2 === parts.length && after.length <= leadIn + leeway
    if (!meetsTurn && index > 0 && index + 1 < parts.length && !meetsLead) radii.push(round(part.radius))
  }
  // A corner drawn without a turn, or a turn entered or left across its tangent.
  const kinks = parts.filter((part, index) => {
    const next = parts[index + 1]
    return next && !unseen.has(index) && distance(part.to, next.from) <= routeShapeLimits.tolerance && !sameWay(part, next)
  }).length
  if (diagonal.length) report.diagonal = diagonal
  if (curves.length) report.curves = curves
  if (radii.length) report.radii = radii
  if (swoops.length) report.swoops = swoops
  if (kinks) report.kinks = kinks
  return Object.keys(report).length > 1 ? report : undefined
}

/**
 * The index of the piece `step` along from `index` (-1 the one before, 1 the one after), past straight pieces too short
 * to see (`routeShapeLimits.unseen`): two bends a sliver apart meet.
 */
function beside(parts: readonly Stretch[], index: number, step: number): number {
  let at = index + step
  const sliver = (part: Stretch | undefined) => part?.kind === 'straight' && part.length < routeShapeLimits.unseen
  while (sliver(parts[at])) at += step
  return at
}
