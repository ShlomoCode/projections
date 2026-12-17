import {expect, test, type Page} from '@playwright/test'
import {build} from 'vite'
import {fileURLToPath} from 'node:url'
import {defaultThemeTokens} from '@githubnext/projections-renderer-sdk/protocol'
import type {LegendBox, LegendScene} from './legend-page.js'

/**
 * A group's legend (`Group`'s `legend`), the key to the marks of the table straight in its body: at the band's end on
 * the title's line where it fits whole, else on a line of its own under the title, from the start, wrapping between its
 * entries and then within an entry's words, inside the band and never cut. Several legends wrap as whole legends first,
 * each named; with meta, the meta keeps the title's line and the legend takes the next.
 */
const kit = fileURLToPath(new URL('../', import.meta.url))

let page: Promise<string> | undefined
/** The legend page: the kit's styles and the default light theme's tokens, and `legend-page.ts` bundled. */
function legendPage() {
  page ??= (async () => {
    const built = await build({
      root: kit,
      configFile: false,
      logLevel: 'warn',
      define: {'process.env.NODE_ENV': '"production"'},
      build: {
        write: false,
        minify: true,
        cssCodeSplit: false,
        lib: {entry: 'browser/legend-page.ts', formats: ['iife'], name: 'legendPage', fileName: () => 'legends.js'},
      },
    })
    const chunks = (Array.isArray(built) ? built : [built]).flatMap(result => ('output' in result ? result.output : []))
    const script = chunks.flatMap(chunk => (chunk.type === 'chunk' ? [chunk.code] : [])).join('\n')
    const css = chunks
      .flatMap(chunk => (chunk.type === 'asset' && chunk.fileName.endsWith('.css') ? [String(chunk.source)] : []))
      .join('\n')
    const variables = Object.entries(defaultThemeTokens('light'))
      .map(([name, value]) => `--projections-${name}: ${value};`)
      .join('\n')
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>:root{${variables}} ${css}</style></head><body><div id="root"></div><script>${script.replaceAll('</script', '<\\/script')}</script></body></html>`
  })()
  return page
}

async function legendAt(target: Page, scene: LegendScene, width: number): Promise<LegendBox> {
  await target.evaluate(([shown, wide]) => globalThis.showLegend(shown, wide), [scene, width] as const)
  const [box] = await target.evaluate(() => globalThis.legendBoxes())
  if (!box) throw new Error(`No group drawn for ${scene}`)
  return box
}

/** What holds at every width: the legend is inside its band, whole, each mark on its words' first line. */
function whole(box: LegendBox, width: number) {
  expect(box.inside, `${box.scene} at ${width}px is inside its band`).toBe(true)
  expect(box.cut, `${box.scene} at ${width}px cuts nothing`).toEqual([])
  expect(box.markApart, `${box.scene} at ${width}px keeps each mark on its words' first line`).toEqual([])
}

/** On a line of its own, the legend starts under the title's text. */
function under(box: LegendBox, width: number) {
  expect(box.beside, `${box.scene} at ${width}px is under the title`).toBe(false)
  expect(Math.abs(box.inset), `${box.scene} at ${width}px starts under the title's text`).toBeLessThan(1)
}

test.beforeEach(async ({page: target}) => {
  await target.setContent(await legendPage())
})

test("a legend that fits beside the title closes the title's line at the band's end", async ({page: target}) => {
  for (const width of [1280, 1024]) {
    const box = await legendAt(target, 'one', width)
    whole(box, width)
    expect(box.beside, `${width}px`).toBe(true)
    expect(box.lines, `${width}px`).toBe(1)
    expect(Math.abs(box.toEnd), `${width}px: ends at the band's end`).toBeLessThan(1)
  }
})

test("a legend too long for the title's line takes its own, from the start, and wraps between its entries", async ({page: target}) => {
  for (const width of [1280, 1024, 390]) {
    const box = await legendAt(target, 'long', width)
    whole(box, width)
    under(box, width)
    // On a line of its own it wraps only where that line is too narrow for it whole.
    if (width === 390) expect(box.lines, `${width}px`).toBeGreaterThan(1)
  }
  // On a phone a short legend wraps too, entry by entry, under the title.
  const narrow = await legendAt(target, 'one', 390)
  whole(narrow, 390)
  under(narrow, 390)
  expect(narrow.lines).toBeGreaterThan(1)
})

test('several legends are each named and wrap as whole legends first', async ({page: target}) => {
  for (const width of [1280, 1024, 390]) {
    const box = await legendAt(target, 'two', width)
    whole(box, width)
    expect(box.names, `${width}px`).toEqual(['Availability', 'Tools'])
    const [first, second] = box.legends
    if (!first || !second) throw new Error(`${width}px: two legends drawn`)
    // The second legend is beside the first where both fit on one line, else on a line of its own from the same start.
    if (Math.abs(second.top - first.top) >= 1) {
      expect(second.top, `${width}px: under the first`).toBeGreaterThanOrEqual(first.bottom - 0.5)
      expect(Math.abs(second.left - first.left), `${width}px: from the same start`).toBeLessThan(1)
    }
  }
  const narrow = await legendAt(target, 'two', 390)
  under(narrow, 390)
})

test("with meta, the meta keeps the title's line and the legend takes the line under it", async ({page: target}) => {
  for (const width of [1280, 1024, 390]) {
    const box = await legendAt(target, 'meta', width)
    whole(box, width)
    under(box, width)
    if (width === 1280) expect(box.metaBeside).toBe(true)
  }
})
