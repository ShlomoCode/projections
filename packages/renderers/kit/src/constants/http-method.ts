// A request method's pill: its box, from the theme's tokens, and how SVG cards lay out the lines it leads.
import {defaultThemeTokens, type ThemeTokenName} from '@githubnext/projections-renderer-sdk/protocol'

const pillTokens = defaultThemeTokens('light')
const pillToken = (name: ThemeTokenName) => Number.parseFloat(pillTokens[name])
/**
 * A request method's pill, one box for `HttpMethod` (http-route.css) and `SvgHttpMethod`, from the theme's default
 * tokens the stylesheet draws it with: one line of the extra-small size tall (`font-size-xs` × `line-height`), `space-1`
 * and its `border-width` on each side of the method, `space-1` before the path, and `radius-sm` corners.
 */
export const httpMethodPill = {
  height: pillToken('font-size-xs') * pillToken('line-height'),
  inset: pillToken('space-1') + pillToken('border-width'),
  gap: pillToken('space-1'),
  radius: pillToken('radius-sm'),
} as const
/** Space between the pills of two lines that each lead with one, as a list of `HttpRoute`s keeps. */
const methodLineGap = 2
/**
 * A request method's pill in an SVG card (`SvgHttpMethod`), in card units at the default text size (`textScale` scales
 * its height): `httpMethodPill`'s box, centred on the capitals of the line it leads. `pitch` is the space a line that
 * leads with one takes in a diff card, whose lines are closer than the pill is tall (`diffCardMetrics.line`), so a
 * relabeled route's old and new pills keep a gap and the lines beside them clear it. `longest` is the most characters
 * a pill holds (`OPTIONS|HEAD`): a longer method, such as a route many methods share, stays text, so no pill is wider
 * than a card can hold. `pathLeast` is the fewest characters a line must keep for the path after its pill (an ellipsis
 * and a character); a line with less room draws its method as text.
 */
export const svgMethodMetrics = {
  padding: httpMethodPill.inset,
  gap: httpMethodPill.gap,
  height: httpMethodPill.height,
  pitch: Math.ceil(httpMethodPill.height) + methodLineGap,
  longest: 12,
  pathLeast: 2,
} as const
