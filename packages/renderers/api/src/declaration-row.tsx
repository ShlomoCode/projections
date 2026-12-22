// A declaration's row in the API renderer's list, and the room the names of rows not drawn yet hold.
import {memo, type CSSProperties, type ReactNode} from 'react'
import type {Entity} from '@githubnext/projections-schemas'
import {identifier, stripeAttribute, type EntityChange} from '@githubnext/projections-renderer-sdk/presentation'
import {changeMark, isAnnounced, isChanged, isDrawn, listedMark} from '@githubnext/projections-renderer-kit'
import {BreakableText, ChangeFooter, Prose, Replacement, useDrawnItem, useSelectControl} from '@githubnext/projections-renderer-kit/react'
import {routeMethod} from './routes.js'
import {plainPill, routePill, showsPreviousLabel, type RoutePill} from './route-pill.js'
import {rowNames, type Names} from './row-names.js'
import {reasonText, type Compatibility} from './compatibility.js'
import type {Side} from './signature.js'
import {CompatibilityFooter} from './compatibility-view.js'
import {Attributes} from './attributes-view.js'
import {PreviousLabel} from './label-view.js'
import {DiffSignature, RevisionSignature} from './signature-view.js'
import {DataChanges} from './data-changes-view.js'
import {DeclarationName} from './name-view.js'

/** The declaration's qualified name, when it says more than its label: `old → new` when it changed. */
function Identity({ids, labels}: {ids: string[]; labels: string[]}) {
  if (ids.every((id, index) => id === labels[index])) return null
  return (
    <code className="semantic-id" {...identifier}>
      {ids.length > 1 && ids[0] !== ids[1] ? (
        // The kit's replacement in text: `old → new` where they fit, the new one under the old (↳) where not.
        <Replacement
          text
          was={
            <del>
              <BreakableText text={ids[0] ?? ''} />
            </del>
          }
          now={
            <span>
              <span className="sr-only"> now </span>
              <BreakableText text={ids[1] ?? ''} />
            </span>
          }
        />
      ) : (
        <BreakableText text={ids.at(-1) ?? ''} />
      )}
    </code>
  )
}

/** A row's emphasis as `--emphasis`, which the kit's change pills in its header fade with. */
function emphasisStyle(emphasis: number): CSSProperties & Record<'--emphasis', number> {
  return {'--emphasis': emphasis}
}

/**
 * One declaration row. In a comparison it ends in a change footer (kit
 * `ChangeFooter`) spanning the row: every row reserves it, and it states the
 * change (`+ Added`, `→ Renamed ~ Modified`) while `emphasis` is above 0.
 */
function Declaration({
  row,
  entity,
  previous,
  pill = plainPill,
  emphasis,
  comparing,
  selected,
  onSelect,
  compatibility,
  diff,
  names,
  compactNames,
  routePrefix,
  routes,
  compact,
  side,
  children,
}: {
  row: EntityChange<Entity>
  entity: Entity
  previous?: Entity | undefined
  /** What its route's method pill shows in the diff (`routePill`). */
  pill?: RoutePill
  emphasis: number
  comparing: boolean
  selected: boolean
  onSelect: (id: string) => void
  compatibility: Compatibility | undefined
  diff: boolean
  /** Qualified names of each revision's declarations, by ID. */
  names: Names
  /** Each revision's names as a compact list writes them: from a declaration's package down (`comparisonNaming`). */
  compactNames: Names
  /** The path prefix its section shows once, which a compact route's name leaves out (`sharedRoutePrefix`). */
  routePrefix: string | undefined
  /** Whether it is in the Routes section, whose names lead with their request method, drawn as the kit's pill. */
  routes: boolean
  /**
   * In a compact list a nested declaration is named by its qualified name alone, on one line, from its package down
   * and cut at its start when it doesn't fit, its whole name in the tooltip.
   */
  compact: boolean
  /** The revision a pane shows, whose names it uses; none in the diff. */
  side?: Side | undefined
  children: ReactNode
}) {
  const selectControl = useSelectControl()
  // A declaration is one thing the list draws, a change when it changed.
  useDrawnItem(isChanged(row))
  const classified = compatibility?.changes.get(row.id)
  const relabelled = showsPreviousLabel(previous, entity, pill)
  const shown = previous ? [previous, entity] : [entity]
  const {ids, qualified, short, shortRuns} = rowNames({entity, previous, side, names, compactNames, compact, routePrefix})
  return (
    <section
      className={`api-declaration${selected ? ' selected' : ''}`}
      data-entity-id={row.id}
      {...{[stripeAttribute]: ''}}
      {...listedMark()}
      {...(diff ? changeMark(row) : {})}
    >
      <div className="api-declaration-name">
        <span className="api-declaration-head" style={emphasisStyle(emphasis)}>
          {relabelled && (
            <span className="api-previous-label">
              <span className="sr-only">Previously </span>
              <PreviousLabel previous={previous} />
              <span aria-hidden="true"> →</span>
            </span>
          )}
          <DeclarationName
            entity={entity}
            qualified={qualified}
            runs={shortRuns}
            shown={short}
            method={routes ? routeMethod(short ?? qualified ?? entity.label) : undefined}
            change={pill.change}
            was={pill.was}
            select={selectControl(selected)}
            onClick={() => onSelect(row.id)}
          />
        </span>
        {!qualified && <Identity ids={ids} labels={shown.map(item => item.label)} />}
      </div>
      <div className="api-declaration-signature">
        {children}
        {diff && classified && (
          <p
            className="api-compatibility-reason"
            data-compatibility={classified.level}
            style={{visibility: isDrawn(emphasis) ? 'visible' : 'hidden', opacity: Math.min(1, emphasis)}}
            aria-hidden={!isAnnounced(emphasis)}
          >
            <Prose>{reasonText(classified)}</Prose>
          </p>
        )}
      </div>
      {comparing &&
        (compatibility ? (
          <CompatibilityFooter row={row} emphasis={emphasis} classified={classified} diff={diff} />
        ) : (
          <ChangeFooter className="api-declaration-footer" change={row} emphasis={emphasis} />
        ))}
    </section>
  )
}

/** What every row of the list is drawn with, the same for all of them. */
type ListProps = Pick<
  Parameters<typeof Declaration>[0],
  'comparing' | 'onSelect' | 'compatibility' | 'diff' | 'names' | 'compactNames' | 'compact'
>

/** A declaration's row with its signature and attributes: both revisions' in the diff, else the pane's (`side`). */
function SignedDeclaration({
  item,
  side,
  emphasis,
  ...list
}: ListProps & {
  item: EntityChange<Entity>
  side: Side
  emphasis: number
  selected: boolean
  routes: boolean
  routePrefix: string | undefined
}) {
  const entity = list.diff ? (item.after ?? item.before) : item[side]
  if (!entity) return null
  if (list.diff) {
    const pill = routePill(item, list.routes)
    return (
      <Declaration {...list} row={item} entity={entity} previous={item.after && item.before} pill={pill} emphasis={emphasis}>
        <div className="api-signature-line">
          <DiffSignature row={item} />
          <Attributes row={item} emphasized={emphasis > 0} />
        </div>
        <DataChanges row={item} emphasis={emphasis} methods={pill} />
      </Declaration>
    )
  }
  return (
    <Declaration {...list} row={item} entity={entity} emphasis={emphasis} side={side}>
      <div className="api-signature-line">
        <RevisionSignature row={item} side={side} emphasized={emphasis > 0} />
        <Attributes row={item} side={side} emphasized={emphasis > 0} />
      </div>
    </Declaration>
  )
}

/** A `SignedDeclaration` drawn again only when something it draws changes, not whenever the host sends a message. */
export const DeclarationRow = memo(SignedDeclaration)

/**
 * Holds a section's name column as wide as the names of the rows it doesn't draw yet need it (`useOpeningRows`), so the
 * rows it opens on stay where they are as the rest arrive.
 */
export function PendingNames({names}: {names: readonly string[]}) {
  const longest = names.reduce((found, name) => (name.length > found.length ? name : found), '')
  if (!longest) return null
  return (
    <div className="api-pending-names" aria-hidden="true">
      <div className="api-declaration-name">
        <span className="api-declaration-head">
          <span className="entity-link api-compact-name" {...identifier}>
            <BreakableText text={longest} />
          </span>
        </span>
      </div>
    </div>
  )
}
