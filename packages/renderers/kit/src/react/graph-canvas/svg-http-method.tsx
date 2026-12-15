// A request method's pill in an SVG card (`SvgHttpMethod`), as `HttpMethod` draws one in HTML.
import {identifier} from '@githubnext/projections-renderer-sdk/presentation'
import {capMiddle, svgMethodMetrics as m} from '../../constants.js'
import {svgMethodWidth} from '../../card-text.js'

/**
 * A request method in a pill, its left edge at `x` and centred on the capitals of the line whose baseline is `baseline`,
 * as a route's card title or a card's **Runs in** row leads with it. The path that follows starts `methodRoom`
 * characters on (`methodLabel` measures a route's label with that room). Neutral, as `HttpMethod` is by default, and
 * never in its item's change hue: in a removed card or row (`change`, or the card's own `data-change`) it follows the
 * text around it, its method struck through and muted on a faint neutral veil.
 */
export function SvgHttpMethod({
  method,
  x,
  baseline,
  change,
  textScale = 1,
  opacity,
}: {
  method: string
  x: number
  baseline: number
  /** Its opacity while it crossfades (a card's old and new label), on the pill's own elements. */
  opacity?: number | undefined
  /** The change of the row it leads, when the row marks its own (a card band's item). */
  change?: 'added' | 'removed' | undefined
  textScale?: number
}) {
  const width = svgMethodWidth(method, textScale)
  const middle = baseline - capMiddle * textScale
  return (
    <g className="pk-svg-http-verb" data-method={method} {...(change ? {'data-change': change} : {})}>
      <rect x={x} y={middle - m.height / 2} width={width} height={m.height} {...(opacity === undefined ? {} : {opacity})} />
      <text x={x + width / 2} y={baseline} textAnchor="middle" {...identifier} {...(opacity === undefined ? {} : {opacity})}>
        {method}
      </text>
    </g>
  )
}

/** Whether a label's first line leads with `method`'s pill room (`methodLabel`): the method, then a space. */
export function leadsWithMethod(lines: readonly string[], method: string | undefined): method is string {
  return method !== undefined && (lines[0]?.startsWith(`${method} `) ?? false)
}

/** A label's lines as they read whole: where its first line leads with the method's pill room, the method, a space, then the rest. */
export function withoutMethod(lines: readonly string[], method: string | undefined): string[] {
  if (!leadsWithMethod(lines, method)) return [...lines]
  const [first = '', ...rest] = lines
  return [`${method} ${first.slice(method.length).trimStart()}`, ...rest]
}

/** The pill of the method a label's first line leads with (`SvgHttpMethod`), or nothing. */
export function MethodPill({
  lines,
  method,
  x,
  y,
  textScale,
  opacity,
}: {
  lines: readonly string[]
  method: string | undefined
  x: number
  y: number
  textScale: number
  opacity?: number | undefined
}) {
  if (!leadsWithMethod(lines, method)) return null
  return <SvgHttpMethod method={method} x={x} baseline={y} textScale={textScale} opacity={opacity} />
}
