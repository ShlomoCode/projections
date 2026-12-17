// A key to the marks a view draws (`Legend`): what each icon, glyph or swatch in a table or grid stands for, drawn
// where the view is, such as in its group's header band (`Group`'s `legend`).
import type {ReactNode} from 'react'
import {keyed} from '@githubnext/projections-renderer-sdk/presentation'
import type {IconName} from '@githubnext/projections-renderer-sdk/protocol'
import {Icon} from './icons.js'

/**
 * One entry of a legend: a mark and what it stands for, in words (`label`, which wraps between its words where its
 * line is too narrow). The mark is an icon of the host's vocabulary (`icon`), as the view draws it, or any node of the
 * view's own (`mark`: a glyph such as `✎`, a swatch).
 */
export type LegendEntry = {label: ReactNode} & ({icon: IconName; mark?: never} | {mark: ReactNode; icon?: never})

/** A legend: its name and its entries, in the order the view's marks are read. */
export interface LegendSpec {
  /**
   * What the legend explains ("Availability"): its accessible name, and shown before its entries where a view has more
   * than one legend, so each reads as a list of its own.
   */
  label: string
  entries: readonly LegendEntry[]
}

/** The legends given as one or as a list, as a list. */
export function legendList(legend: LegendSpec | readonly LegendSpec[]): readonly LegendSpec[] {
  return isLegendList(legend) ? legend : [legend]
}

function isLegendList(legend: LegendSpec | readonly LegendSpec[]): legend is readonly LegendSpec[] {
  return Array.isArray(legend)
}

/** An entry's mark: its icon, or its own node as it is. */
function markOf(entry: LegendEntry): ReactNode {
  return entry.icon === undefined ? entry.mark : <Icon name={entry.icon} />
}

/** An entry's key: its words where they are text, which a legend lists once each. */
const entryKey = (entry: LegendEntry) => (typeof entry.label === 'string' ? entry.label : 'entry')

/**
 * A legend, or several side by side: each a list of entries, a mark then the words it stands for, muted. Entries wrap
 * between one another where the line is too narrow for them all, and an entry's words wrap between themselves after
 * its mark, which stays on their first line; nothing is cut. Several legends wrap as whole legends first, each named
 * before its entries (`named`, by default when there is more than one), so they never read as one list. It is lines of
 * its own, not one label, so it keeps every line's box. `Group`'s `legend` draws it in the header band; draw it
 * yourself anywhere else a view needs its key.
 */
export function Legend({
  legend,
  named,
  className,
}: {
  legend: LegendSpec | readonly LegendSpec[]
  /** Whether each legend's `label` is shown before its entries; by default only when there is more than one legend. */
  named?: boolean
  className?: string
}) {
  const legends = legendList(legend)
  const shown = named ?? legends.length > 1
  return (
    <div className={className ? `pk-legends ${className}` : 'pk-legends'}>
      {keyed(legends, each => each.label).map(([legendKey, each]) => (
        <div key={legendKey} className="pk-legend">
          {shown && (
            <span className="pk-legend-name" aria-hidden="true">
              {each.label}
            </span>
          )}
          <ul className="pk-legend-entries" aria-label={each.label}>
            {keyed(each.entries, entryKey).map(([key, entry]) => (
              <li key={key} className="pk-legend-entry">
                <span className="pk-legend-mark">{markOf(entry)}</span>
                <span className="pk-legend-label">{entry.label}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
