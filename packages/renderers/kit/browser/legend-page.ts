// The legend page's script (legends.spec.ts bundles it): groups that hold a table straight in their body with the key
// to its marks in their header band (`Group`'s `legend`), composed from the kit alone, with no CSS of their own: one
// legend, two, a long one, and one beside meta. Its measures say where each legend is drawn against its band.
import {createElement as h} from 'react'
import {flushSync} from 'react-dom'
import {createRoot} from 'react-dom/client'
import type {TableRow} from '../src/table.js'
import {DataTable, type DataTableColumn} from '../src/react/data-table.js'
import {ContentView, Group} from '../src/react/layout-components.js'
import {Icon} from '../src/react/icons.js'
import type {LegendSpec} from '../src/react/legend-list.js'
import '../react.css'

export type LegendScene = 'one' | 'two' | 'long' | 'meta'

/** Where a group's legend is drawn, against its band and its title. */
export interface LegendBox {
  scene: string
  /** Whether it is on the title's line rather than under it. */
  beside: boolean
  /** How far it ends from the end of the band's content box: 0 at the band's end. */
  toEnd: number
  /** How far it starts (its first mark or name) from the title's text. */
  inset: number
  /** How many lines its entries are drawn on. */
  lines: number
  /** Whether it is drawn inside its band. */
  inside: boolean
  /** The entries whose words are cut, or which overflow their legend. */
  cut: string[]
  /** The entries whose mark isn't on the first line of their words. */
  markApart: string[]
  /** Each legend's name as shown, if it is. */
  names: string[]
  /** Each legend's box, top and left, for several. */
  legends: {top: number; bottom: number; left: number}[]
  /** Whether the meta is on the title's line. */
  metaBeside: boolean | undefined
}

declare global {
  var showLegend: (scene: LegendScene, width: number) => void
  var legendBoxes: () => LegendBox[]
}

const container = document.getElementById('root')
if (!container) throw new Error('The page has no #root')
const root = createRoot(container)

type Mark = 'start' | 'search' | 'none'
const marks: Record<Mark, 'include' | 'visible' | 'exclude'> = {start: 'include', search: 'visible', none: 'exclude'}
const said: Record<Mark, string> = {start: 'From the start', search: 'Through tool search', none: 'Not offered'}
const contexts = ['Chat', 'Inline', 'Edits', 'Agent', 'Review', 'CLI', 'Cloud agent', 'Terminal', 'Notebook']
const order: readonly Mark[] = ['start', 'search', 'none']
const markAt = (index: number): Mark => order[index % order.length] ?? 'none'

interface Tool {
  name: string
  marks: Mark[]
}
const tools: Tool[] = ['search_code', 'get_file_contents', 'list_issues', 'create_issue'].map((name, row) => ({
  name,
  marks: contexts.map((_, column) => markAt(row + column)),
}))
const rows: TableRow<Tool>[] = tools.map(tool => ({id: tool.name, after: tool, status: 'unchanged'}))
const columns: DataTableColumn<Tool>[] = [
  {id: 'tool', label: 'Tool', font: 'code', value: tool => tool.name},
  ...contexts.map((context, index): DataTableColumn<Tool> => ({
    id: context,
    label: context,
    width: 'fit',
    value: tool => said[tool.marks[index] ?? 'none'],
    render: tool => h(Icon, {name: marks[tool.marks[index] ?? 'none']}),
  })),
]

const availability: LegendSpec = {
  label: 'Availability',
  entries: [
    {icon: 'include', label: 'In the agent’s tools from the start'},
    {icon: 'visible', label: 'Found through tool search'},
    {icon: 'exclude', label: 'Not offered'},
  ],
}
const writes: LegendSpec = {label: 'Tools', entries: [{mark: '✎', label: 'Writes to the repository'}]}
const long: LegendSpec = {
  label: 'Availability',
  entries: [
    {icon: 'include', label: 'Listed in the agent’s tools from its first turn, before it asks for anything'},
    {icon: 'visible', label: 'Not listed at first: the agent finds it through tool search when a task needs it'},
    {icon: 'exclude', label: 'Not offered in this context, even through tool search'},
  ],
}

const scenes: Record<LegendScene, {legend: LegendSpec | LegendSpec[]; meta?: string}> = {
  one: {legend: availability},
  two: {legend: [availability, writes]},
  long: {legend: long},
  meta: {legend: availability, meta: 'Estimated with the token estimator'},
}

globalThis.showLegend = (scene, width) => {
  const {legend, meta} = scenes[scene]
  flushSync(() => {
    root.render(
      h(
        'div',
        {className: 'pk', 'data-mode': 'extraction', style: {width}},
        h(ContentView, {
          children: h(
            'div',
            {'data-scene': scene},
            h(Group, {
              title: 'Tool availability',
              legend,
              ...(meta ? {meta} : {}),
              children: h(DataTable<Tool>, {label: 'Tool availability', columns, rows, comparing: false}),
            }),
          ),
        }),
      ),
    )
  })
}

/** The element `selector` finds in `within`, which the page always draws. */
function found(within: ParentNode, selector: string): Element {
  const element = within.querySelector(selector)
  if (!element) throw new Error(`The page draws no ${selector}`)
  return element
}

/** The boxes of an element's text, one per line part. */
const textBoxes = (element: Element) => {
  const range = document.createRange()
  range.selectNodeContents(element)
  return [...range.getClientRects()].filter(box => box.width > 0)
}
const top = (boxes: DOMRect[]) => Math.min(...boxes.map(box => box.top))
const bottom = (boxes: DOMRect[]) => Math.max(...boxes.map(box => box.bottom))
const left = (boxes: DOMRect[]) => Math.min(...boxes.map(box => box.left))

/** Whether an entry's mark is centred off the first line of its words. */
function markApart(entry: Element): boolean {
  const mark = found(entry, '.pk-legend-mark').getBoundingClientRect()
  const [first] = textBoxes(found(entry, '.pk-legend-label'))
  if (!first) return true
  const centre = (mark.top + mark.bottom) / 2
  return centre < first.top || centre > first.bottom
}

globalThis.legendBoxes = () =>
  [...document.querySelectorAll('.pk-group')].map(group => {
    const header = found(group, '.pk-group-header')
    const band = header.getBoundingClientRect()
    // The end of the band's content box: inside its border (a band over a table draws one) and its padding.
    const contentEnd = band.left + header.clientLeft + header.clientWidth - Number.parseFloat(getComputedStyle(header).paddingInlineEnd)
    const title = textBoxes(found(group, '.pk-group-label'))
    const legend = found(group, '.pk-group-legend')
    const labels = [...legend.querySelectorAll('.pk-legend-label')]
    const words = labels.flatMap(label => textBoxes(label))
    const box = legend.getBoundingClientRect()
    const meta = group.querySelector('.pk-group-aside')
    return {
      scene: group.closest('[data-scene]')?.getAttribute('data-scene') ?? '',
      beside: top(words) < bottom(title),
      toEnd: contentEnd - box.right,
      inset: box.left - left(title),
      lines: new Set(words.map(word => Math.round(word.top))).size,
      inside: box.top >= band.top - 0.5 && box.bottom <= band.bottom + 0.5 && box.right <= contentEnd + 0.5,
      cut: labels
        .filter(label => label.scrollWidth > label.clientWidth + 0.5 || label.getBoundingClientRect().right > box.right + 0.5)
        .map(label => label.textContent),
      markApart: [...legend.querySelectorAll('.pk-legend-entry')].filter(markApart).map(entry => entry.textContent),
      names: [...legend.querySelectorAll('.pk-legend-name')].map(name => name.textContent),
      legends: [...legend.querySelectorAll('.pk-legend')].map(each => {
        const rect = each.getBoundingClientRect()
        return {top: rect.top, bottom: rect.bottom, left: rect.left}
      }),
      metaBeside: meta ? top(textBoxes(meta)) < bottom(title) : undefined,
    }
  })
