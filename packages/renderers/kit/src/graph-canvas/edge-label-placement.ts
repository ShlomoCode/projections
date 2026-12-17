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
}

/** PROTOTYPE: which wrapping the mock-up draws, read from the page (`__projectionsEdgeLabelWrap`): A is today's. */
export type EdgeLabelWrapMode = 'A' | 'B' | 'C' | 'D'

/** PROTOTYPE: the mock-up's wrapping, set on the page by the sheet's capture script; today's single line otherwise. */
export function edgeLabelWrapMode(): EdgeLabelWrapMode {
  const mode: unknown = Reflect.get(globalThis, '__projectionsEdgeLabelWrap')
  return mode === 'B' || mode === 'C' || mode === 'D' ? mode : 'A'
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
export function wrappedPillSize(lines: readonly EdgeLabelPart[][], measure: TextMeasure = estimate, scale = 1): {width: number; height: number} {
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
  const fits = (box: LabelBox, own: ReadonlySet<string>) =>
    (!frame || within(box, frame)) &&
    !obstacles.cards.some(card => near(box, card, gap)) &&
    !placed.some(other => near(box, other.box, gap)) &&
    outlines.every(outline => within(box, outline) || !near(box, outline, 0)) &&
    !samples.some(line => !own.has(line.key) && line.points.some(point => inside(point, box)))
  for (const request of order) {
    if (obstacles.hidden?.has(request.label.key)) {
      hidden.push(request.label)
      continue
    }
    const own = new Set(request.label.members)
    const pill = candidates(request, measure, obstacles.scale ?? 1)
      .map(({centre, size, wrapped}) => ({
        centre,
        box: {x: Math.round(centre.x - size.width / 2), y: Math.round(centre.y - size.height / 2), ...size},
        ...(wrapped ? {wrapped} : {}),
      }))
      .find(candidate => fits(candidate.box, own))
    if (pill) placed.push({label: request.label, ...pill})
    else hidden.push(request.label)
  }
  return {placed, hidden}
}

/** PROTOTYPE: a place a pill may take, in one of its forms. */
interface Candidate {
  centre: Point
  size: {width: number; height: number}
  wrapped?: PlacedEdgeLabel['wrapped']
}

/**
 * PROTOTYPE: the places a label's pill may take, in the order tried, by the mock-up's option (`edgeLabelWrapMode`).
 * A: today's one line. B: one line everywhere first, then wrapped everywhere. C: B, but on a vertical run the wrapped
 * form first. D: C, and a wrapped pill on a horizontal run too, before the curve, so a pair never splits for want of a
 * single straight place.
 */
function candidates(request: EdgeLabelRequest, measure: TextMeasure, scale: number): Candidate[] {
  const {route, label} = request
  const mode = edgeLabelWrapMode()
  const single = pillSize(label, measure, scale)
  const at = (size: Candidate['size'], wrapped?: Candidate['wrapped']) => (centre: Point): Candidate =>
    wrapped ? {centre, size, wrapped} : {centre, size}
  const lines = mode === 'A' ? undefined : wrappedLines(label)
  if (!lines) return centres(route, single).map(at(single))
  const size = wrappedPillSize(lines, measure, scale)
  const wrapped = {
    lines,
    firstBaseline: (edgeLabelMetrics.height / 2 + edgeLabelMetrics.baseline) * scale,
    lineHeight: edgeLabelWrapMetrics.lineHeight * scale,
    radius: edgeLabelWrapMetrics.radius * scale,
  }
  if (mode === 'B') return [...centres(route, single).map(at(single)), ...centres(route, size).map(at(size, wrapped))]
  const vertical = (run: ReturnType<typeof straightRuns>[number]) => Math.abs(run.direction.y) > Math.abs(run.direction.x)
  const onRuns = straightRuns(route).flatMap(run => {
    const one = runCentres(run, single).map(at(single))
    const two = runCentres(run, size).map(at(size, wrapped))
    return vertical(run) ? [...two, ...one] : [...one, ...(mode === 'D' ? two : [])]
  })
  const rest = mode === 'D' ? [] : straightRuns(route).filter(run => !vertical(run)).flatMap(run => runCentres(run, size).map(at(size, wrapped)))
  return [...onRuns, ...curveCentres(route, single).map(at(single)), ...rest, ...curveCentres(route, size).map(at(size, wrapped))]
}

/**
 * The labels left out at either of a transition's endpoint layouts (`placeEdgeLabels` at progress 0 and 1), as
 * `EdgeLabelObstacles.hidden`: one left out at either end is left out throughout.
 */
export function endpointHidden(endpoints: readonly {hidden: readonly EdgeLabel[]}[]): Set<string> {
  return new Set(endpoints.flatMap(({hidden}) => hidden.map(label => label.key)))
}
