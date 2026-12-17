// Edge labels as drawn (#739): pills on their routes, and a note under a drawing whose labels didn't all fit.
import {labelText, type EdgeLabel, type EdgeLabelPart} from '../../graph-canvas/edge-labels.js'
import {edgeLabelStyle, edgeLabelWrapMode, type LabelBox, type PlacedEdgeLabel} from '../../graph-canvas/edge-label-placement.js'
import type {Point} from '../../edge-arrows.js'
import {keyed} from '@githubnext/projections-renderer-sdk/presentation'
import {edgeLabelMetrics} from '../../constants/react.js'
import {changeTextFill} from '../../emphasis.js'
import {useLayoutEffect, useRef, type RefObject} from 'react'
import {filteredAttribute} from '@githubnext/projections-renderer-sdk/interactions'

/** A part's paint: muted text by its class, or its change hue blended in by its emphasis (`changeTextFill`). */
function partFill(part: EdgeLabelPart): {fill: string} | undefined {
  if (part.tone === 'muted') return undefined
  return {fill: changeTextFill(part.tone, part.emphasis)}
}

/**
 * The placed labels (`placeEdgeLabels`), over the routes: each a pill on the stage's color, so its line breaks around
 * it, with its text muted or in its relationship's change hue as strongly as its arrow is highlighted. Each fades with
 * the relationship that carries it (`opacityOf`), so a label is never more present than its line. The layer takes no
 * pointer events: a click or hover on a label reaches the relationship's line under it.
 */
export function EdgeLabelLayer({
  placed,
  opacityOf,
  recedes,
  strokeOf,
}: {
  placed: readonly PlacedEdgeLabel[]
  /** PROTOTYPE (option D-leader): the stroke of the line that carries a label (`edgeStroke`), for its leader. */
  strokeOf?: (key: string) => {className: string; style: object; strokeDasharray: string | undefined} | undefined
  opacityOf: (key: string) => number
  /** Whether the arrow carrying a label recedes outside the focus (GraphCanvas `focus`, `linkRecedes`): its pill does too. */
  recedes: (key: string) => boolean
}) {
  const layer = useRef<SVGGElement>(null)
  useFilteredWithArrows(layer)
  if (!placed.length) return null
  return (
    <g ref={layer} className="pk-edge-labels" aria-hidden="true">
      {placed.map(({label, box, centre, wrapped, anchor, textShift = 0, throughText, hung}) => (
        <g
          key={label.key}
          className={`pk-edge-label${recedes(label.key) ? ' receded' : ''}`}
          opacity={opacityOf(label.key)}
          data-edge-label-of={label.key}
          data-edge-label-centre={`${centre.x},${centre.y}`}
          {...(wrapped ? {'data-edge-label-wrapped': wrapped.lines.length} : {})}
          {...(anchor ? {'data-edge-label-beside': ''} : {})}
          {...(throughText ? {'data-edge-label-through-text': ''} : {})}
          {...(hung ? {'data-edge-label-hung': ''} : {})}
        >
          <title>{labelText(label)}</title>
          {anchor && edgeLabelWrapMode() === 'L' ? <Leader box={box} anchor={anchor} stroke={strokeOf?.(label.key)} /> : null}
          <rect
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            rx={wrapped ? wrapped.radius : box.height / 2}
            {...pillShape(strokeOf?.(label.key))}
          />
          {wrapped ? (
            <text className="pk-edge-label-text" textAnchor="middle">
              {wrapped.lines.map((line, index) => (
                <tspan
                  key={labelText({parts: line})}
                  x={box.x + box.width / 2}
                  y={box.y + wrapped.firstBaseline + index * wrapped.lineHeight}
                >
                  <LabelParts parts={line} />
                </tspan>
              ))}
            </text>
          ) : (
            <text
              className="pk-edge-label-text"
              x={box.x + box.width / 2 + textShift}
              y={box.y + box.height / 2 + (edgeLabelMetrics.baseline * box.height) / edgeLabelMetrics.height}
              textAnchor="middle"
            >
              <LabelParts parts={label.parts} />
            </text>
          )}
        </g>
      ))}
    </g>
  )
}

/**
 * PROTOTYPE (option D-leader): a pill set beside its line, joined to it by a leader from the pill's nearest edge to the
 * point of the line it sits by, stroked as the line is (`edgeStroke`): its color, weight and dash.
 */
function Leader({
  box,
  anchor,
  stroke,
}: {
  box: LabelBox
  anchor: Point
  stroke: ReturnType<NonNullable<Parameters<typeof EdgeLabelLayer>[0]['strokeOf']>>
}) {
  const from = {x: Math.min(Math.max(anchor.x, box.x), box.x + box.width), y: Math.min(Math.max(anchor.y, box.y), box.y + box.height)}
  return (
    <line
      x1={from.x}
      y1={from.y}
      x2={anchor.x}
      y2={anchor.y}
      className={`pk-edge-label-leader ${stroke?.className ?? 'graph-edge'}`}
      style={stroke?.style}
      strokeDasharray={stroke?.strokeDasharray}
      fill="none"
    />
  )
}

/**
 * PROTOTYPE (option E): a pill's shape as the mock-up's style draws it (`edgeLabelStyle`): today's (the stage's color,
 * no border), a fill on the cards' surface, a border in its edge's own stroke (color, weight and dash), or both.
 */
function pillShape(stroke: ReturnType<NonNullable<Parameters<typeof EdgeLabelLayer>[0]['strokeOf']>>): {
  className: string
  style?: object
  strokeDasharray?: string
} {
  const style = edgeLabelStyle()
  if (style === 'none') return {className: 'pk-edge-label-back'}
  const fill = style === 'border' ? 'none' : 'var(--surface)'
  if (style === 'fill') return {className: 'pk-edge-label-back', style: {fill}}
  return {
    className: `pk-edge-label-back ${stroke?.className ?? 'graph-edge'}`,
    style: {...stroke?.style, fill},
    ...(stroke?.strokeDasharray ? {strokeDasharray: stroke.strokeDasharray} : {}),
  }
}

/** A label's runs of text, each in its tone. */
function LabelParts({parts}: {parts: readonly EdgeLabelPart[]}) {
  return (
    <>
      {keyed(parts, part => part.text).map(([key, part]) => (
        <tspan key={key} className={`pk-edge-label-${part.tone}`} style={partFill(part)}>
          {part.text}
        </tspan>
      ))}
    </>
  )
}

/**
 * Each pill recedes with its arrow: the host's filter and find mark the arrow (`data-projections-filtered`, which the
 * SDK sets on entity elements, the arrow kept while any relationship it draws matches), and its pill, which isn't one,
 * takes the same mark, kept in step as the marks change.
 */
function useFilteredWithArrows(layer: RefObject<SVGGElement | null>): void {
  useLayoutEffect(() => {
    const element = layer.current
    const svg = element?.ownerSVGElement
    if (!element || !svg) return undefined
    const sync = () => {
      for (const pill of element.querySelectorAll('[data-edge-label-of]')) {
        const arrow = svg.querySelector(`.graph-link[data-edge-key="${CSS.escape(pill.getAttribute('data-edge-label-of') ?? '')}"]`)
        const filtered = arrow?.hasAttribute(filteredAttribute) ?? false
        if (filtered !== pill.hasAttribute(filteredAttribute)) pill.toggleAttribute(filteredAttribute, filtered)
      }
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(svg, {subtree: true, attributes: true, attributeFilter: [filteredAttribute]})
    return () => observer.disconnect()
  })
}

/**
 * The note under a drawing some of whose labels had no room: how many, which their relationships' tooltips name. With
 * `reserved` (an animated drawing that labels any pair, where labels come and go as it plays), its band is kept, hidden,
 * while it has nothing to say, so the stage never resizes as it plays.
 */
export function EdgeLabelNote({hidden, reserved}: {hidden: readonly EdgeLabel[]; reserved: boolean}) {
  const count = hidden.length
  if (!count && !reserved) return null
  if (!count) {
    return (
      <div className="pk-edge-label-note graph-notice-reserved" aria-hidden="true">
        {noRoomNote(1)}
      </div>
    )
  }
  return (
    <div
      className="pk-edge-label-note"
      role="note"
      title={noRoomNote(count)}
      data-edge-labels-hidden={hidden.map(label => label.key).join(' ')}
    >
      {noRoomNote(count)}
    </div>
  )
}

/** What the note says of `count` labels that had no room. */
function noRoomNote(count: number): string {
  return `${count} edge ${count === 1 ? 'label' : 'labels'} had no room: hover an edge for its kinds.`
}
