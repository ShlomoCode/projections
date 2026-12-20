// The checks that routed links go around the cards (or report the ones that can't), and keep clear of the boundaries
// round cards with room for their arrowheads.
import type {RouteCraft, RouteMeasurement, RouteShape, StageSubject} from '../../types.js'
import {routeCraftLimits} from '../../measure/route-craft.js'
import {routeShapeLimits} from '../../measure/route-craft/constants.js'
import {routeShapeOf} from '../../measure/route-shape.js'
import type {CheckDriver} from '../catalog.js'
import {Skip, binding, limit, primaryMode, type Checks, type Settings} from '../support.js'
import {recordSwitch, scopeSwitches, switchable} from './switches.js'

/** The link routes in the diff, when the subject has one, and at the end of the animation. */
async function measured(
  driver: CheckDriver,
  subject: StageSubject,
  {modes}: Settings,
): Promise<{where: string; routes: RouteMeasurement}[]> {
  const views =
    subject.mode === 'comparison' && modes.includes('diff')
      ? [
          {where: 'In the diff', options: {progress: 1, comparisonMode: 'diff' as const}},
          {where: 'At the end', options: {progress: 1, ...primaryMode(subject, modes)}},
        ]
      : [{where: 'At the end', options: {progress: 1, ...primaryMode(subject, modes)}}]
  const out: {where: string; routes: RouteMeasurement}[] = []
  for (const {where, options} of views) {
    await driver.load(subject, options)
    await driver.measure('settle')
    const routes = await driver.measure<RouteMeasurement | undefined>('routes')
    if (!routes) throw new Skip("The probe doesn't measure link routes (the 'routes' call).")
    out.push({where, routes})
  }
  if (!out.some(({routes}) => routes.count)) throw new Skip('The renderer routes no links between cards (data-projections-route).')
  return out
}

const names = (list: readonly string[]) => [...new Set(list)].join(', ')

/** What a link falls short on, one line each. */
function craftLines(where: string, link: RouteCraft): string[] {
  const lines: string[] = []
  const {approach, headRoom, along, corner} = routeCraftLimits
  if (link.approach !== undefined) {
    lines.push(
      `${where}, ${link.id} bends ${link.approach}px behind its arrowhead: run straight at least ${approach}px into the head (the kit's routes end with \`arrowHeadLeadIn\`)`,
    )
  }
  if (link.crowded !== undefined && link.crowded.length > 0) {
    lines.push(
      `${where}, ${link.id} crosses the outline of ${names(link.crowded)} less than ${headRoom}px behind its arrowhead: pad the boundary so the head and its straight run fit inside it (the kit's \`boundaryPadding\`)`,
    )
  }
  for (const {boundary, length} of link.along ?? []) {
    lines.push(
      `${where}, ${link.id} runs along the outline of ${boundary} for ${length}px (more than ${along}px): keep routes a gutter off boundary outlines (the kit's \`boundaryGutter\`), crossing them only to enter or leave`,
    )
  }
  if (link.corners !== undefined && link.corners.length > 0) {
    lines.push(
      `${where}, ${link.id} crosses the outline of ${names(link.corners)} within ${corner}px of a corner: cross an outline square to it, away from its corners`,
    )
  }
  if (link.headings !== undefined && link.headings.length > 0) {
    lines.push(`${where}, ${link.id} crosses the heading of ${names(link.headings)}: route round a boundary's heading, never over it`)
  }
  if (link.through !== undefined && link.through.length > 0) {
    lines.push(
      `${where}, ${link.id} passes through ${names(link.through)}, which holds neither of its ends: route through the gaps between boundaries`,
    )
  }
  return lines
}

/**
 * How the routes drawn while each switch between the Changes scope and All moves the picture break the kit's shape: in
 * the frames between where a route was drawn before the switch and where it rests after it, each link the first time
 * its drawing breaks the shape, one line for each way it does. None where no switch can be recorded (see `switchable`)
 * or one never lands (`scope-switch` reports that).
 */
async function movingShapeLines(driver: CheckDriver, subject: StageSubject, {modes}: Settings): Promise<string[]> {
  let filter
  try {
    filter = await switchable(driver, subject, modes)
  } catch (error) {
    if (error instanceof Skip) return []
    throw error
  }
  const lines: string[] = []
  for (const [where, to] of scopeSwitches) {
    const recording = await recordSwitch({...driver, filter}, to, {routes: true})
    if (!recording) break
    const [first, last] = [recording.frames[0]?.routes ?? {}, recording.frames.at(-1)?.routes ?? {}]
    const read = new Map<string, RouteShape | undefined>()
    const broken = new Set<string>()
    for (const frame of recording.frames.slice(1, -1)) {
      for (const [key, d] of Object.entries(frame.routes ?? {})) {
        // A route drawn as it was before the switch or as it rests after it isn't moving: `measured` reads it at rest.
        if (broken.has(key) || d === first[key] || d === last[key]) continue
        if (!read.has(d)) read.set(d, routeShapeOf(key, d))
        const shape = read.get(d)
        if (!shape) continue
        broken.add(key)
        lines.push(...shapeLines(`Switching ${where}, ${Math.round(frame.ms)} ms in`, {...shape, id: key}))
      }
    }
  }
  return lines
}

/** How a link's shape breaks the kit's, one line each. */
function shapeLines(where: string, link: RouteShape): string[] {
  const {standardRadius} = routeShapeLimits
  const lines: string[] = []
  const list = (values: readonly number[]) => values.map(value => `${value}px`).join(', ')
  if (link.diagonal !== undefined && link.diagonal.length > 0) {
    lines.push(
      `${where}, ${link.id} runs diagonally (${list(link.diagonal)}): draw every run horizontal or vertical, as the kit's routes are (\`orthogonalSpline\`)`,
    )
  }
  for (const {degrees, radius} of link.curves ?? []) {
    lines.push(
      `${where}, ${link.id} curves ${degrees}° at a radius of ${radius}px, not a quarter turn square to the page: join its runs with quarter turns (\`orthogonalSpline\`)`,
    )
  }
  if (link.radii !== undefined && link.radii.length > 0) {
    lines.push(
      `${where}, ${link.id} turns at a radius of ${list(link.radii)}: turn at ${standardRadius}px (the kit's \`routeRadius\`), smaller only where a turn meets the next, the route's start or its arrowhead's lead-in`,
    )
  }
  for (const {shift, extent, slant} of link.swoops ?? []) {
    lines.push(
      `${where}, ${link.id} shifts ${shift}px sideways over ${extent}px with a ${slant}px slant: a small shift is a brief S, no longer than two ${standardRadius}px turns with a short slant (\`briefSpline\`)`,
    )
  }
  if (link.kinks !== undefined && link.kinks > 0) {
    lines.push(`${where}, ${link.id} has ${link.kinks} corner(s) drawn without a turn: round each with a quarter turn`)
  }
  return lines
}

export const routeChecks: Pick<Checks, 'link-routes' | 'link-craft' | 'link-shape'> = {
  async 'link-routes'(driver, subject, settings) {
    const failures: string[] = []
    for (const {where, routes} of await measured(driver, subject, settings)) {
      for (const link of routes.crossing) {
        failures.push(
          `${where}, no route around the cards exists for ${link.id}: it is drawn across ${link.crosses.join(', ') || 'a card'}, the way that overlaps them least.`,
        )
      }
    }
    return failures.slice(0, limit)
  },

  async 'link-craft'(driver, subject, settings) {
    const failures: string[] = []
    for (const {where, routes} of await measured(driver, subject, settings)) {
      if (!routes.craft) throw new Skip("The probe doesn't measure how links meet boundaries (the 'routes' call's craft).")
      for (const link of routes.craft) failures.push(...craftLines(where, link))
    }
    return failures.length > limit ? [...failures.slice(0, limit), `… and ${failures.length - limit} more.`] : failures
  },
  async 'link-shape'(driver, subject, settings) {
    const resting: string[] = []
    for (const {where, routes} of await measured(driver, subject, settings)) {
      if (!routes.shape) throw new Skip("The probe doesn't measure the shape of links (the 'routes' call's shape).")
      for (const link of routes.shape) resting.push(...shapeLines(where, link))
    }
    const moving = await movingShapeLines(driver, subject, settings)
    const failures = [...resting, ...moving]
    const listed = failures.length > limit ? [...failures.slice(0, limit), `… and ${failures.length - limit} more.`] : failures
    // A renderer whose routes are all square at rest routes square, so a route that leaves its shape while it moves fails.
    return resting.length ? listed : binding(listed)
  },
}
