// Edge labels (#739): each label placed on its route, clear of cards, other labels, lines and outlines.
import type {Point} from '../edge-arrows.js'
import {sampleSpline, type Spline} from '../splines.js'
import {edgeLabelMetrics, edgeLabelWrapMetrics} from '../constants/react.js'
import type {EdgeLabel, EdgeLabelPart} from './edge-labels.js'
import {centres, curveCentres, runCentres, straightRuns} from './edge-label-runs.js'

/** A box in layout units. */
export interface LabelBox {
  /** Its left edge. */
  x: number
  /** Its top edge. */
  y: number
  /** Its width. */
  width: number
  /** Its height. */
  height: number
}

/** A label placed on its route as a pill. */
export interface PlacedEdgeLabel {
  /** The label placed. */
  label: EdgeLabel
  /** Its pill's box. */
  box: LabelBox
  /** Where its text is centred: on its route. */
  centre: Point
  /** PROTOTYPE: its lines when wrapped (one kind each), with the first baseline below its top and the line height. */
  wrapped?: {lines: EdgeLabelPart[][]; firstBaseline: number; lineHeight: number; radius: number}
  /** PROTOTYPE (options D, D-near, D-leader): set beside its line rather than on it; the point of the line it sits by. */
  anchor?: Point
  /** PROTOTYPE (option E): how far its text's centre sits right of the box's centre (E3's text starts after its cap). */
  textShift?: number
  /** PROTOTYPE (option E): whether its own edge passes through its text, not only its padding or cap. */
  throughText?: boolean
  /** PROTOTYPE (option E): how it is placed: hung on a vertical stretch, or centred on its line. */
  hung?: boolean
}

/** PROTOTYPE: which wrapping the mock-up draws, read from the page (`__projectionsEdgeLabelWrap`): A is today's. */
export type EdgeLabelWrapMode = 'A' | 'B' | 'C' | 'D' | 'N' | 'L' | 'E1' | 'E2' | 'E3'

/** PROTOTYPE: how an option E pill is drawn: a fill, a border in its edge's stroke, or both; `none` is today's pill. */
export type EdgeLabelStyle = 'none' | 'fill' | 'border' | 'both'

const wrapModes: readonly string[] = ['B', 'C', 'D', 'N', 'L', 'E1', 'E2', 'E3']

/** The mock-up's option as the capture script sets it: `E2` or `E2-fill`, say. */
function rawMode(): string[] {
  const mode: unknown = Reflect.get(globalThis, '__projectionsEdgeLabelWrap')
  return typeof mode === 'string' ? mode.split('-') : []
}

/** PROTOTYPE: the mock-up's wrapping, set on the page by the sheet's capture script; today's single line otherwise. */
export function edgeLabelWrapMode(): EdgeLabelWrapMode {
  const [mode] = rawMode()
  return mode !== undefined && wrapModes.includes(mode) ? (mode as EdgeLabelWrapMode) : 'A'
}

/** PROTOTYPE: an option E pill's style (`E2-fill`); both by default, and none outside option E. */
export function edgeLabelStyle(): EdgeLabelStyle {
  if (!edgeLabelWrapMode().startsWith('E')) return 'none'
  const [, style] = rawMode()
  return style === 'fill' || style === 'border' ? style : 'both'
}

/** PROTOTYPE: a label's lines when wrapped: one per kind, broken only at its separators; none when it has one kind. */
export function wrappedLines(label: Pick<EdgeLabel, 'parts'>): EdgeLabelPart[][] | undefined {
  const lines: EdgeLabelPart[][] = [[]]
  for (const part of label.parts) {
    if (part.tone === 'muted' && part.text.trim() === '·') lines.push([])
    else lines.at(-1)?.push(part)
  }
  const kept = lines.filter(line => line.length > 0)
  return kept.length > 1 ? kept : undefined
}

/**
 * PROTOTYPE: a wrapped pill's size: as wide as its widest line and `edgeLabelMetrics.inset` each side, and a one-line
 * pill's height plus `edgeLabelWrapMetrics.lineHeight` for each further line, all grown by the text's scale.
 */
export function wrappedPillSize(
  lines: readonly EdgeLabelPart[][],
  measure: TextMeasure = estimate,
  scale = 1,
): {width: number; height: number} {
  const {inset, height} = edgeLabelMetrics
  const widest = Math.max(...lines.map(line => line.reduce((width, part) => width + measure(part.text), 0)))
  return {width: Math.ceil(widest + inset * 2), height: Math.ceil((height + edgeLabelWrapMetrics.lineHeight * (lines.length - 1)) * scale)}
}

/** Measures the pill's text, in layout units. */
export type TextMeasure = (text: string) => number

/** The kit's estimate of the pill's text width: the prose advance per character (`edgeLabelMetrics`). */
const estimate: TextMeasure = text => text.length * edgeLabelMetrics.advance

const measures = new Map<string, TextMeasure>()

/**
 * The pill's text width as the page draws it: measured on a canvas in the theme's extra-small sans, once per font,
 * else (outside a browser) the kit's estimate.
 */
export function canvasTextMeasure(): TextMeasure {
  if (typeof document === 'undefined') return estimate
  const style = getComputedStyle(document.documentElement)
  const size = style.getPropertyValue('--projections-font-size-xs').trim() || '12px'
  const font = `${size} ${style.getPropertyValue('--projections-font-family').trim() || 'sans-serif'}`
  const known = measures.get(font)
  if (known) return known
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return estimate
  const measure: TextMeasure = text => {
    context.font = font
    return context.measureText(text).width
  }
  measures.set(font, measure)
  return measure
}

/**
 * How much larger than `edgeLabelMetrics.fontSize` the theme's extra-small text is, which the pill's height and its
 * text's baseline grow by; 1 outside a browser, or for a size that isn't in pixels.
 */
export function canvasTextScale(): number {
  if (typeof document === 'undefined') return 1
  const size = getComputedStyle(document.documentElement).getPropertyValue('--projections-font-size-xs').trim()
  const pixels = size.endsWith('px') ? Number.parseFloat(size) : Number.NaN
  return Number.isFinite(pixels) && pixels > 0 ? pixels / edgeLabelMetrics.fontSize : 1
}

/**
 * A pill's size for its text: whole units, so its box's edges land on whole pixels at 1×. Its height grows with the
 * text's size (`scale`, `canvasTextScale`), so the glyphs stay inside the box collisions are checked against.
 */
export function pillSize(label: Pick<EdgeLabel, 'parts'>, measure: TextMeasure = estimate, scale = 1): {width: number; height: number} {
  const {inset, height} = edgeLabelMetrics
  const text = label.parts.reduce((width, part) => width + measure(part.text), 0)
  return {width: Math.ceil(text + inset * 2), height: Math.ceil(height * scale)}
}

/** Whether two boxes come within `gap` of each other. */
function near(a: LabelBox, b: LabelBox, gap: number): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap
}

/** Whether a box lies wholly inside another. */
function within(a: LabelBox, b: LabelBox): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height
}

/** Whether a point lies inside a box. */
function inside(point: Point, box: LabelBox): boolean {
  return point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height
}

/** What `placeEdgeLabels` places: a label and the route of the relationship that carries it. */
export interface EdgeLabelRequest {
  /** The label to place. */
  label: EdgeLabel
  /** The route of the relationship that carries it, as drawn. */
  route: Spline
}

/** What a label must keep clear of (`placeEdgeLabels`). */
export interface EdgeLabelObstacles {
  /** Cards' boxes: a label keeps `edgeLabelMetrics.gap` from each. */
  cards: readonly LabelBox[]
  /** Every drawn relationship's route, by key: a label covers no line but its own. */
  lines: ReadonlyMap<string, Spline>
  /** Boundaries' outlines: a label lies wholly inside or wholly outside each, never across its outline. */
  outlines?: readonly LabelBox[]
  /** The drawing's bounds: a pill lies wholly inside them, so the view never cuts it off; with no room there, none. */
  frame?: LabelBox
  /** Measures the pill's text (`canvasTextMeasure`); the kit's estimate by default. */
  measure?: TextMeasure
  /** How much larger than `edgeLabelMetrics.fontSize` the pill's text is (`canvasTextScale`); 1 by default. */
  scale?: number
  /**
   * Labels, by key, left out throughout a transition (`endpointHidden`), so a label doesn't appear and vanish as room
   * opens and closes while cards reflow.
   */
  hidden?: ReadonlySet<string>
}

/**
 * Places each label on its route. A label is a pill centred on its route's longest straight run, sliding along it and
 * then trying shorter runs (or, on a route with no straight run long enough, points along its curve from the middle
 * out), at the first place where it keeps `edgeLabelMetrics.gap` from every card and every label already placed,
 * covers no other relationship's line and crosses no boundary's outline. Labels are placed by key, so a frame places
 * them the same way every time. A label with no such place is never shrunk: it is left out (`hidden`), and the drawing
 * says so.
 */
export function placeEdgeLabels(
  requests: readonly EdgeLabelRequest[],
  obstacles: EdgeLabelObstacles,
): {placed: PlacedEdgeLabel[]; hidden: EdgeLabel[]} {
  const {gap, sampleSpacing} = edgeLabelMetrics
  const measure = obstacles.measure ?? estimate
  const outlines = obstacles.outlines ?? []
  const samples = [...obstacles.lines].map(([key, route]) => ({key, points: sampleSpline(route, sampleSpacing)}))
  const placed: PlacedEdgeLabel[] = []
  const hidden: EdgeLabel[] = []
  const order = requests.toSorted((a, b) => a.label.key.localeCompare(b.label.key))
  const {frame} = obstacles
  const otherClearance = edgeLabelWrapMode().startsWith('E') ? edgeLabelWrapMetrics.otherLineClearance : 0
  const fits = (box: LabelBox, own: ReadonlySet<string>) =>
    (!frame || within(box, frame)) &&
    !obstacles.cards.some(card => near(box, card, gap)) &&
    !placed.some(other => near(box, other.box, gap)) &&
    outlines.every(outline => within(box, outline) || !near(box, outline, 0)) &&
    !samples.some(line => !own.has(line.key) && line.points.some(point => inside(point, grown(box, otherClearance))))
  for (const request of order) {
    if (obstacles.hidden?.has(request.label.key)) {
      hidden.push(request.label)
      continue
    }
    const own = new Set(request.label.members)
    const nearOnly = edgeLabelWrapMode() === 'N'
    const pill = candidates(request, measure, obstacles.scale ?? 1)
      .map(({centre, size, wrapped, anchor, textShift, hung}) => ({
        centre,
        box: {x: Math.round(centre.x - size.width / 2), y: Math.round(centre.y - size.height / 2), ...size},
        ...(wrapped ? {wrapped} : {}),
        ...(anchor ? {anchor} : {}),
        ...(textShift ? {textShift} : {}),
        ...(hung ? {hung} : {}),
      }))
      .find(
        candidate =>
          fits(candidate.box, own) &&
          (!nearOnly || !candidate.anchor || nearestOwn(candidate.box, own, samples)) &&
          (!edgeLabelWrapMode().startsWith('E') || clearOfEnds(candidate.box, request.route)),
      )
    if (edgeLabelWrapMode() !== 'A' || Reflect.get(globalThis, '__projectionsEdgeLabelDebugOn'))
      debugRecord(request, measure, obstacles, placed, samples, own, Boolean(pill))
    if (pill && edgeLabelWrapMode().startsWith('E')) {
      const mine = samples.filter(line => request.label.members.includes(line.key))
      const text = textBox(pill.box, pill.textShift ?? 0, measureText(request.label, pill.wrapped, measure), obstacles.scale ?? 1)
      Object.assign(pill, {throughText: mine.some(line => line.points.some(point => inside(point, text)))})
    }
    if (pill) placed.push({label: request.label, ...pill})
    else hidden.push(request.label)
  }
  return {placed, hidden}
}

/** PROTOTYPE: why each place a label might take was turned down, kept on the page for the mock-up's counts. */
function debugRecord(
  request: EdgeLabelRequest,
  measure: TextMeasure,
  obstacles: EdgeLabelObstacles,
  placed: readonly PlacedEdgeLabel[],
  samples: readonly {key: string; points: Point[]}[],
  own: ReadonlySet<string>,
  found: boolean,
): void {
  const {gap} = edgeLabelMetrics
  const reasons: Record<string, number> = {}
  const list = candidates(request, measure, obstacles.scale ?? 1)
  for (const {centre, size, wrapped} of list) {
    const box = {x: Math.round(centre.x - size.width / 2), y: Math.round(centre.y - size.height / 2), ...size}
    const form = wrapped ? 'wrapped' : 'single'
    const why: string[] = []
    if (obstacles.frame && !within(box, obstacles.frame)) why.push('frame')
    if (obstacles.cards.some(card => near(box, card, gap))) why.push('card')
    if (placed.some(other => near(box, other.box, gap))) why.push('pill')
    if (!(obstacles.outlines ?? []).every(outline => within(box, outline) || !near(box, outline, 0))) why.push('outline')
    if (samples.some(line => !own.has(line.key) && line.points.some(point => inside(point, box)))) why.push('line')
    const reason = `${form}:${why.join('+') || 'fits'}`
    reasons[reason] = (reasons[reason] ?? 0) + 1
  }
  const runs = straightRuns(request.route).map(run => ({length: Math.round(run.length), dx: run.direction.x, dy: run.direction.y}))
  const record = {
    key: request.label.key,
    found,
    candidates: list.length,
    reasons,
    runs,
    single: pillSize(request.label, measure, obstacles.scale),
  }
  const log: unknown[] = Reflect.get(globalThis, '__projectionsEdgeLabelDebug') ?? []
  log.push(record)
  Reflect.set(globalThis, '__projectionsEdgeLabelDebug', log.slice(-200))
}

/** PROTOTYPE: a place a pill may take, in one of its forms. */
interface Candidate {
  centre: Point
  size: {width: number; height: number}
  wrapped?: PlacedEdgeLabel['wrapped']
  /** Set beside its line: the point of the line it sits by. */
  anchor?: Point
  /** Option E3: its text's centre right of the box's centre. */
  textShift?: number
  /** Option E1/E3: hung on a vertical stretch. */
  hung?: boolean
}

/** PROTOTYPE: how far a point lies from a box: 0 inside it. */
function distanceToBox(point: Point, box: LabelBox): number {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width))
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height))
  return Math.hypot(dx, dy)
}

/**
 * PROTOTYPE (option D-near): whether a box set beside its line is nearer its own line than any other line by
 * `edgeLabelWrapMetrics.besideNearMargin`, so the pill can't be read as another relationship's.
 */
function nearestOwn(box: LabelBox, own: ReadonlySet<string>, samples: readonly {key: string; points: Point[]}[]): boolean {
  const nearest = (lines: readonly {points: Point[]}[]) =>
    Math.min(Infinity, ...lines.flatMap(line => line.points.map(point => distanceToBox(point, box))))
  const mine = nearest(samples.filter(line => own.has(line.key)))
  const others = nearest(samples.filter(line => !own.has(line.key)))
  return others >= mine + edgeLabelWrapMetrics.besideNearMargin
}

/**
 * PROTOTYPE: the places a label's pill may take, in the order tried, by the mock-up's option (`edgeLabelWrapMode`).
 * A: today's one line. B: one line everywhere first, then wrapped everywhere. C: on a vertical run the wrapped form
 * first, otherwise as B. D: C, then (only where nothing on the line fits) beside the line, one line before wrapped.
 * D-near (N) and D-leader (L): B, then beside the line as D; D-near keeps a beside place only when it is clearly
 * nearer its own line (`nearestOwn`), and D-leader draws a leader to its line.
 */
function candidates(request: EdgeLabelRequest, measure: TextMeasure, scale: number): Candidate[] {
  const {route, label} = request
  const mode = edgeLabelWrapMode()
  const single = pillSize(label, measure, scale)
  const at =
    (size: Candidate['size'], wrapped?: Candidate['wrapped']) =>
    (centre: Point): Candidate =>
      wrapped ? {centre, size, wrapped} : {centre, size}
  const lines = wrappedLines(label)
  if (mode === 'A') return centres(route, single).map(at(single))
  const size = lines ? wrappedPillSize(lines, measure, scale) : single
  const wrapped = lines && {
    lines,
    firstBaseline: (edgeLabelMetrics.height / 2 + edgeLabelMetrics.baseline) * scale,
    lineHeight: edgeLabelWrapMetrics.lineHeight * scale,
    radius: edgeLabelWrapMetrics.radius * scale,
  }
  const besides = (): Candidate[] => [
    ...beside(route, single).map(({centre, anchor}) => ({centre, anchor, size: single})),
    ...(wrapped ? beside(route, size).map(({centre, anchor}) => ({centre, anchor, size, wrapped})) : []),
  ]
  const onLineB = [...centres(route, single).map(at(single)), ...(wrapped ? centres(route, size).map(at(size, wrapped)) : [])]
  if (mode === 'E1' || mode === 'E2' || mode === 'E3') return familyE(mode, request, measure, scale, single, size, wrapped)
  if (mode === 'B') return onLineB
  if (mode === 'N' || mode === 'L') return [...onLineB, ...besides()]
  const vertical = (run: ReturnType<typeof straightRuns>[number]) => Math.abs(run.direction.y) > Math.abs(run.direction.x)
  const runs = straightRuns(route)
  const onRuns = runs.flatMap(run => {
    const one = runCentres(run, single).map(at(single))
    const stacked = wrapped ? runCentres(run, size).map(at(size, wrapped)) : []
    return vertical(run) ? [...stacked, ...one] : one
  })
  const rest = wrapped ? runs.filter(run => !vertical(run)).flatMap(run => runCentres(run, size).map(at(size, wrapped))) : []
  const onLine = [
    ...onRuns,
    ...curveCentres(route, single).map(at(single)),
    ...rest,
    ...(wrapped ? curveCentres(route, size).map(at(size, wrapped)) : []),
  ]
  if (mode === 'C') return onLine
  return [...onLine, ...besides()]
}

/**
 * PROTOTYPE (options D, D-near, D-leader): centres beside a route rather than on it: at points along it from its middle
 * out, where it runs mostly straight, a box set `edgeLabelWrapMetrics.besideGap` to one side of the line (right, then
 * left, of a vertical stretch; above, then below, a horizontal one), with the point it sits by. Every other check still
 * applies.
 */
function beside(route: Spline, size: {width: number; height: number}): {centre: Point; anchor: Point}[] {
  const {besideGap, besideStraightness} = edgeLabelWrapMetrics
  const points = sampleSpline(route, edgeLabelMetrics.slide)
  const middle = (points.length - 1) / 2
  const order = points.map((_, index) => index).toSorted((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  return order.flatMap(index => {
    const a = points[Math.max(0, index - 1)]
    const b = points[Math.min(points.length - 1, index + 1)]
    const point = points[index]
    if (!a || !b || !point) return []
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const way = {x: (b.x - a.x) / length, y: (b.y - a.y) / length}
    if (Math.abs(way.y) >= besideStraightness) {
      const off = besideGap + size.width / 2
      return [
        {centre: {x: point.x + off, y: point.y}, anchor: point},
        {centre: {x: point.x - off, y: point.y}, anchor: point},
      ]
    }
    if (Math.abs(way.x) >= besideStraightness) {
      const off = besideGap + size.height / 2
      return [
        {centre: {x: point.x, y: point.y - off}, anchor: point},
        {centre: {x: point.x, y: point.y + off}, anchor: point},
      ]
    }
    return []
  })
}

/** PROTOTYPE (option E): a box grown by `by` on every side. */
function grown(box: LabelBox, by: number): LabelBox {
  return {x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2}
}

/**
 * PROTOTYPE (option E): whether a box keeps `edgeLabelMetrics.endClearance` from its route's ends, so it never covers
 * its arrowhead or origin dot, however far past a short run it reaches.
 */
function clearOfEnds(box: LabelBox, route: Spline): boolean {
  const ends = [route[0], route.at(-1)].filter((point): point is Point => point !== undefined)
  return ends.every(point => !inside(point, grown(box, edgeLabelMetrics.endClearance)))
}

/** PROTOTYPE (option E): a label's text width as drawn: its widest line when wrapped. */
function measureText(label: Pick<EdgeLabel, 'parts'>, wrapped: PlacedEdgeLabel['wrapped'], measure: TextMeasure): number {
  const lines = wrapped?.lines ?? [label.parts]
  return Math.max(...lines.map(line => line.reduce((width, part) => width + measure(part.text), 0)))
}

/** PROTOTYPE (option E): the box a pill's glyphs take: its text's width about its text's centre, one line of text high. */
function textBox(box: LabelBox, shift: number, width: number, scale: number): LabelBox {
  const height = edgeLabelMetrics.fontSize * scale
  const lines = Math.max(1, Math.round((box.height - edgeLabelMetrics.height * scale) / (edgeLabelWrapMetrics.lineHeight * scale)) + 1)
  const tall = height + (lines - 1) * edgeLabelWrapMetrics.lineHeight * scale
  return {x: box.x + box.width / 2 + shift - width / 2, y: box.y + (box.height - tall) / 2, width, height: tall}
}

/**
 * PROTOTYPE (option E): the places a pill may take when its shape may overlap only its own edge.
 * E1 hangs it on a vertical stretch with the edge through the centre of its first letter; E3 with the edge through its
 * start cap and the text just after; both centre it on horizontal runs and curves, as today. E2 centres it on its edge
 * anywhere along the route, however far past a short run it reaches. Each tries a wrapped pill only where B would.
 */
function familyE(
  mode: 'E1' | 'E2' | 'E3',
  request: EdgeLabelRequest,
  measure: TextMeasure,
  scale: number,
  single: {width: number; height: number},
  size: {width: number; height: number},
  wrapped: PlacedEdgeLabel['wrapped'] | undefined,
): Candidate[] {
  const {route, label} = request
  const centred =
    (box: {width: number; height: number}) =>
    (centre: Point): Candidate => ({centre, size: box})
  const fallback = wrapped ? centres(route, size).map(centre => ({centre, size, wrapped})) : []
  const points = sampleSpline(route, edgeLabelMetrics.slide)
  const middle = (points.length - 1) / 2
  const order = points.map((_, index) => index).toSorted((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  const wayAt = (index: number): Point => {
    const a = points[Math.max(0, index - 1)]
    const b = points[Math.min(points.length - 1, index + 1)]
    const length = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0
    return a && b && length > 0 ? {x: (b.x - a.x) / length, y: (b.y - a.y) / length} : {x: 0, y: 0}
  }
  if (mode === 'E2') {
    const anywhere = order.flatMap(index => (points[index] ? [centred(single)(points[index])] : []))
    return [...centres(route, single).map(centred(single)), ...anywhere, ...fallback]
  }
  const text = label.parts.reduce((width, part) => width + measure(part.text), 0)
  const {inset, height} = edgeLabelMetrics
  const first = measure(label.parts[0]?.text.trimStart().charAt(0) ?? '')
  const cap = (height * scale) / 2
  const lead = mode === 'E3' ? cap + edgeLabelWrapMetrics.capTextGap * scale : inset
  const hangSize = {width: Math.ceil(text + lead + inset), height: single.height}
  // Where the edge crosses the pill, from its left side: the first letter's centre (E1), or the start cap's (E3).
  const cross = mode === 'E3' ? cap : inset + first / 2
  const textShift = (lead - inset) / 2
  const hang = (point: Point): Candidate => ({
    centre: {x: point.x - cross + hangSize.width / 2, y: point.y},
    size: hangSize,
    hung: true,
    ...(textShift ? {textShift} : {}),
  })
  const vertical = (way: Point) => Math.abs(way.y) >= edgeLabelWrapMetrics.hangStraightness
  const runs = straightRuns(route).flatMap(run =>
    Math.abs(run.direction.y) > Math.abs(run.direction.x)
      ? runCentres(run, {width: hangSize.height, height: hangSize.height}).map(hang)
      : runCentres(run, single).map(centred(single)),
  )
  const hangs = order.flatMap(index => {
    const point = points[index]
    return point && vertical(wayAt(index)) ? [hang(point)] : []
  })
  return [...runs, ...hangs, ...curveCentres(route, single).map(centred(single)), ...fallback]
}

/**
 * The labels left out at either of a transition's endpoint layouts (`placeEdgeLabels` at progress 0 and 1), as
 * `EdgeLabelObstacles.hidden`: one left out at either end is left out throughout.
 */
export function endpointHidden(endpoints: readonly {hidden: readonly EdgeLabel[]}[]): Set<string> {
  return new Set(endpoints.flatMap(({hidden}) => hidden.map(label => label.key)))
}
