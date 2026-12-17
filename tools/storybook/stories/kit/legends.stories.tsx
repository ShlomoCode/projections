import type {CSSProperties} from 'react'
import type {Meta, StoryObj} from '@storybook/react-vite'
import {hostTheme, themeStyle} from '@githubnext/projections-host'
import kitStyles from '@githubnext/projections-renderer-kit/react.css?inline'
import type {TableRow} from '@githubnext/projections-renderer-kit'
import {ContentView, DataTable, Group, Icon, type DataTableColumn, type LegendSpec} from '@githubnext/projections-renderer-kit/react'
import {ScopedStyles} from '../../src/scoped-styles.js'

/**
 * The renderer kit's group legend (`Group`'s `legend`, drawn by `Legend`): the key to the marks of a table straight in
 * the group's body, in the header band at its end where it fits beside the title, else on a line of its own under it.
 * One legend, two (each named), a long one, and one beside meta, in the theme the toolbar picks.
 */
const meta = {
  title: 'Renderer kit/Legends',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Mark = 'start' | 'search' | 'none'
/** The kit's closest marks until the vocabulary has check, search and x. */
const icons = {start: 'include', search: 'visible', none: 'exclude'} as const
const said: Record<Mark, string> = {start: 'In the tools from the start', search: 'Found through tool search', none: 'Not offered'}
const contexts = ['Chat', 'Inline', 'Edits', 'Agent', 'Review', 'CLI', 'Cloud agent', 'Terminal', 'Notebook']
const order: readonly Mark[] = ['start', 'search', 'none']
const markAt = (index: number): Mark => order[index % order.length] ?? 'none'

interface Tool {
  name: string
  writes: boolean
  marks: Mark[]
}
const tools: Tool[] = (
  [
    ['search_code', false],
    ['get_file_contents', false],
    ['list_issues', false],
    ['create_issue', true],
    ['list_pull_requests', false],
    ['create_pull_request', true],
  ] as const
).map(([name, writes], row) => ({name, writes, marks: contexts.map((_, column) => markAt(row * 2 + column))}))
const rows: TableRow<Tool>[] = tools.map(tool => ({id: tool.name, after: tool, status: 'unchanged'}))

function columns(marked: boolean): DataTableColumn<Tool>[] {
  return [
    {id: 'tool', label: 'Tool', font: 'code', value: tool => (marked && tool.writes ? `${tool.name} ✎` : tool.name)},
    ...contexts.map((context, index): DataTableColumn<Tool> => ({
      id: context,
      label: context,
      width: 'fit',
      value: tool => said[tool.marks[index] ?? 'none'],
      render: tool => <Icon name={icons[tool.marks[index] ?? 'none']} />,
    })),
  ]
}

const availability: LegendSpec = {
  label: 'Availability',
  entries: [
    {icon: icons.start, label: 'In the agent’s tools from the start'},
    {icon: icons.search, label: 'Found through tool search'},
    {icon: icons.none, label: 'Not offered'},
  ],
}
const writes: LegendSpec = {label: 'Tools', entries: [{mark: '✎', label: 'Writes to the repository'}]}
const long: LegendSpec = {
  label: 'Availability',
  entries: [
    {icon: icons.start, label: 'Listed in the agent’s tools from its first turn, before it asks for anything'},
    {icon: icons.search, label: 'Not listed at first: the agent finds it through tool search when a task needs it'},
    {icon: icons.none, label: 'Not offered in this context, even through tool search'},
  ],
}

const cases: {key: string; title: string; legend: LegendSpec | LegendSpec[]; meta?: string}[] = [
  {key: 'one', title: 'Tool availability', legend: availability},
  {key: 'two', title: 'Tool availability', legend: [availability, writes]},
  {key: 'long', title: 'Tool availability', legend: long},
  {key: 'meta', title: 'Tool availability', legend: availability, meta: 'Measured in 9 contexts'},
]

const stack: CSSProperties = {display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px'}

export const Tables: Story = {
  name: 'Tables with their key',
  render: (_, {globals}) => {
    const mode = globals.theme === 'dark' ? 'dark' : 'light'
    return (
      <ScopedStyles css={kitStyles} marker="kit-styles">
        <div
          className="pk"
          data-mode="extraction"
          data-color-mode={mode}
          style={{
            ...(themeStyle(hostTheme(mode)) as CSSProperties),
            colorScheme: mode,
            background: 'var(--projections-color-surface-canvas)',
            minHeight: '100vh',
          }}
        >
          <ContentView>
            <div style={stack}>
              {cases.map(found => (
                <div key={found.key} data-case={found.key}>
                  <Group title={found.title} legend={found.legend} {...(found.meta ? {meta: found.meta} : {})}>
                    <DataTable label={found.title} columns={columns(Array.isArray(found.legend))} rows={rows} comparing={false} />
                  </Group>
                </div>
              ))}
            </div>
          </ContentView>
        </div>
      </ScopedStyles>
    )
  },
}
