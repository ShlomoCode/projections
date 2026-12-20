import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import test, {type TestContext} from 'node:test'
import {fileURLToPath} from 'node:url'
import {
  analyze,
  defaults,
  type Extraction,
  type ExtractorContext,
  type Json,
  printed,
  run,
  TYPESCRIPT_PUBLIC_API,
} from '@githubnext/projections-sdk/extractors/typescript-public-api'

// The repository's root, where the workspace installs `typescript`, as a project's checkout would.
const checkout = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)))
const PACKAGE = '@fixture/widgets'
const configuration = {
  compilerOptions: {strict: true, module: 'nodenext', moduleResolution: 'nodenext', target: 'es2022', noEmit: true},
  include: ['src'],
}

/** A package of `files` (beside its manifest and tsconfig), extracted with the `printed` stage after the built-in's. */
async function extract(t: TestContext, files: Record<string, string>, withPrinted = true): Promise<Extraction> {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'printed-')))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const all = {'package.json': JSON.stringify({name: PACKAGE, type: 'module'}), 'tsconfig.json': JSON.stringify(configuration), ...files}
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), {recursive: true})
    writeFileSync(path.join(root, file), text)
  }
  const definition = {id: 'api', extractor: 'typescript-public-api', renderer: 'api', inputs: {entrypoints: {'.': 'src/index.ts'}}}
  const context: ExtractorContext = {
    extractor: 'typescript-public-api',
    files: Object.keys(all),
    toolchain: {checkout},
    input: {
      protocolVersion: 0,
      projection: {id: 'api', definition},
      repository: {root, mode: 'materialized', revision: {kind: 'commit', commit: 'fixture', ref: 'HEAD', dirty: false}},
      capabilities: {trusted: false, network: false},
    },
  }
  const pipeline = withPrinted ? defaults().after(TYPESCRIPT_PUBLIC_API.MEMBERS, printed()) : defaults()
  return run(await analyze(context), pipeline)
}

/** Each entity's `contract.printed`, by the part of its ID after the package and subpath. */
function texts(extraction: Extraction): Map<string, Json | undefined> {
  const prefix = `ts-api:${encodeURIComponent(PACKAGE)}:.:`
  return new Map(
    extraction.entities.map(entity => {
      const contract = entity.data?.contract
      const facts = typeof contract === 'object' && contract !== null && !Array.isArray(contract) ? contract : {}
      return [entity.id.slice(prefix.length), facts.printed]
    }),
  )
}

const impl = `export class Widget {
  static readonly version = 1;
  constructor(public readonly name: string) {}
  resize(width: number): void;
  resize(width: number, height: number): void;
  resize(width: number, height?: number): void {}
}
`

test('a type-only re-export changes the printed declaration, which the other facts miss', async t => {
  const before = texts(await extract(t, {'src/impl.ts': impl, 'src/index.ts': 'export { Widget } from "./impl.js";\n'}))
  const after = texts(await extract(t, {'src/impl.ts': impl, 'src/index.ts': 'export type { Widget } from "./impl.js";\n'}))
  // A container's text leaves out its members drawn as entities of their own, which have theirs.
  assert.equal(before.get('Widget'), 'export { Widget } from "<module>";\nexport declare class Widget {\n}')
  assert.equal(after.get('Widget'), 'export type { Widget } from "<module>";\nexport declare class Widget {\n}')
  assert.equal(after.get('Widget:instance:resize'), 'resize(width: number): void;\nresize(width: number, height: number): void;')
  assert.equal(after.get('Widget:instance:name'), 'readonly name: string;')
  assert.equal(after.get('Widget:static:version'), 'static readonly version = 1;')
  assert.equal(after.get('Widget:constructor'), 'constructor(name: string);')
})

test("a merged declaration's value side and a rebound type parameter change the printed declarations", async t => {
  const source = (companion: string, outer: string, namespace: string) => `export interface Companion { host: string }
export const Companion = ${companion};
export function run(x: number): string { return String(x) }
export namespace run { ${namespace} }
export class Outer<T> {
  readonly outerVal: T
  constructor(outerVal: T) { this.outerVal = outerVal }
  shadow<T>(inner: T) { return { outer: ${outer}, inner } }
}
`
  const before = texts(
    await extract(t, {
      'src/index.ts': source('{ create(host: string): Companion { return { host } } }', 'this.outerVal', 'export const version = 1'),
    }),
  )
  const after = texts(await extract(t, {'src/index.ts': source('{}', 'inner', '')}))
  assert.equal(
    before.get('Companion'),
    'export interface Companion {\n}\nexport declare const Companion: {\n    create(host: string): Companion;\n};',
  )
  assert.equal(after.get('Companion'), 'export interface Companion {\n}\nexport declare const Companion: {};')
  // TypeScript's own emit names the class's T `T_1` inside the method, so which T is returned shows.
  assert.equal(before.get('Outer:instance:shadow'), 'shadow<T>(inner: T): {\n    inner: T;\n    outer: T_1;\n};')
  assert.equal(after.get('Outer:instance:shadow'), 'shadow<T>(inner: T): {\n    inner: T;\n    outer: T;\n};')
  assert.equal(
    before.get('run'),
    'export declare function run(x: number): string;\nexport declare namespace run {\n    const version = 1;\n}',
  )
  assert.equal(after.get('run'), 'export declare function run(x: number): string;\nexport declare namespace run { }')
})

test("formatting, comments, member and union order and a file moved between the package's modules print the same", async t => {
  const before = await extract(t, {
    'src/impl.ts': `/** A widget. */\n${impl}`,
    'src/index.ts': 'export { Widget } from "./impl.js";\nexport type Status = "open" | "closed";\n',
  })
  const after = await extract(t, {
    'src/widgets/widget.ts': `export class Widget {
  resize(width: number): void
  resize(width: number, height: number): void
  resize(width: number, height?: number): void {}
  constructor(public readonly name: string) {}
  // Moved.
  static readonly version = 1
}
`,
    'src/index.ts':
      '// Moved to its own module.\nexport { Widget } from "./widgets/widget.js";\n\nexport type Status = "closed" | "open";\n',
  })
  assert.deepEqual(texts(after), texts(before))
  assert.ok([...texts(after).values()].every(text => typeof text === 'string'))
})

test('a class with private members keeps the module declaring it, so moving it shows', async t => {
  const nominal = 'export class Token {\n  #value = 1;\n}\n'
  const before = texts(await extract(t, {'src/token.ts': nominal, 'src/index.ts': 'export { Token } from "./token.js";\n'}))
  const after = texts(await extract(t, {'src/other.ts': nominal, 'src/index.ts': 'export { Token } from "./other.js";\n'}))
  assert.equal(before.get('Token'), 'export { Token } from "src/token.ts";\nexport declare class Token {\n    #private;\n}')
  assert.equal(after.get('Token'), 'export { Token } from "src/other.ts";\nexport declare class Token {\n    #private;\n}')
})

test('the built-in leaves the stage out until readers know the fact', async t => {
  const extraction = await extract(t, {'src/impl.ts': impl, 'src/index.ts': 'export { Widget } from "./impl.js";\n'}, false)
  assert.ok([...texts(extraction).values()].every(text => text === undefined))
})
