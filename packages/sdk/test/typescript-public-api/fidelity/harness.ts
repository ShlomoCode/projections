// PROTOTYPE (not for merge): measures "fail visible" for typescript-public-api.
//
//   node harness.ts show <root> [inputs-json]
//   node harness.ts pair <before> <after> [inputs-json]
//   node harness.ts history <repository> <commits> <pathspec> [inputs-json]
//
// Each side is extracted with the built-in's default composition plus the declaration stage. Per entity present on both
// sides, it reports whether a structured field changed (data other than the declaration text, on it or on any member
// below it), whether the canonical declaration changed (normalized and raw), and the residue: entities whose declaration
// changed while nothing structured did, which a comparison would otherwise show as unchanged.
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readdirSync, rmSync, mkdirSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {
  analyze,
  type Entity,
  type Extraction,
  type ExtractorContext,
  defaults,
  run,
  TYPESCRIPT_PUBLIC_API,
} from '@githubnext/projections-sdk/extractors/typescript-public-api'
import {declarationStage, NORMALIZED, RAW} from './declaration.ts'

const NORMALIZED_FIELD = 'declaration'
const RAW_FIELD = 'declarationRaw'
const DECLARATION_FIELDS = new Set([NORMALIZED_FIELD, RAW_FIELD])
// The repository whose installed `typescript` the extractor reads with, as a project's checkout would provide it.
const checkout = path.resolve(fileURLToPath(new URL('../../../../../', import.meta.url)))

function filesOf(root: string): string[] {
  const found: string[] = []
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) found.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
  walk(root)
  return found
}

function contextFor(root: string, inputs: Record<string, unknown>): ExtractorContext {
  return {
    extractor: 'typescript-public-api',
    files: filesOf(root),
    toolchain: {checkout},
    input: {
      protocolVersion: 0,
      projection: {id: 'api', definition: {id: 'api', extractor: 'typescript-public-api', renderer: 'api', inputs}},
      repository: {root, mode: 'materialized', revision: {kind: 'commit', commit: 'prototype', ref: 'HEAD', dirty: false}},
      capabilities: {trusted: false, network: false},
    },
  } as unknown as ExtractorContext
}

export interface Timed {
  extraction: Extraction
  milliseconds: number
}

export async function extractTree(root: string, inputs: Record<string, unknown> = {}): Promise<Timed> {
  const started = performance.now()
  const pipeline = defaults().after(TYPESCRIPT_PUBLIC_API.MEMBERS, declarationStage({[NORMALIZED_FIELD]: NORMALIZED, [RAW_FIELD]: RAW}))
  const extraction = await run(await analyze(contextFor(root, inputs)), pipeline)
  return {extraction, milliseconds: performance.now() - started}
}

const structured = (entity: Entity): string => {
  const data = Object.fromEntries(Object.entries(entity.data ?? {}).filter(([key]) => !DECLARATION_FIELDS.has(key)))
  return JSON.stringify({kind: entity.kind, label: entity.label, data})
}

export interface Comparison {
  exports: number
  structuredChanges: string[]
  added: string[]
  removed: string[]
  declarationChanged: string[]
  rawChanged: string[]
  residue: {id: string; before: string; after: string}[]
  rawResidue: string[]
}

export function compare(before: Extraction, after: Extraction): Comparison {
  const old = new Map(before.entities.map(entity => [entity.id, entity]))
  const next = new Map(after.entities.map(entity => [entity.id, entity]))
  const added = [...next.keys()].filter(id => !old.has(id))
  const removed = [...old.keys()].filter(id => !next.has(id))
  const structuredChanges = [...next.keys()].filter(id => old.has(id) && structured(old.get(id)!) !== structured(next.get(id)!))
  const touched = [...added, ...removed, ...structuredChanges]
  const covered = (id: string) => touched.some(each => each === id || each.startsWith(`${id}:`))
  const withText = [...next.values()].filter(entity => typeof entity.data?.[NORMALIZED_FIELD] === 'string' && old.has(entity.id))
  const differs = (field: string) => (entity: Entity) => old.get(entity.id)?.data?.[field] !== entity.data?.[field]
  const declarationChanged = withText.filter(differs(NORMALIZED_FIELD)).map(entity => entity.id)
  const rawChanged = withText.filter(differs(RAW_FIELD)).map(entity => entity.id)
  const residue = declarationChanged
    .filter(id => !covered(id))
    .map(id => ({id, before: String(old.get(id)!.data![NORMALIZED_FIELD]), after: String(next.get(id)!.data![NORMALIZED_FIELD])}))
  return {
    exports: withText.length,
    structuredChanges,
    added,
    removed,
    declarationChanged,
    rawChanged,
    residue,
    rawResidue: rawChanged.filter(id => !covered(id)),
  }
}

async function pair(before: string, after: string, inputs: Record<string, unknown>) {
  const a = await extractTree(path.resolve(before), inputs)
  const b = await extractTree(path.resolve(after), inputs)
  const result = compare(a.extraction, b.extraction)
  console.log(JSON.stringify({...result, milliseconds: [Math.round(a.milliseconds), Math.round(b.milliseconds)]}, null, 2))
}

async function history(repository: string, count: number, pathspec: string, inputs: Record<string, unknown>) {
  const git = (...args: string[]) => execFileSync('git', ['-C', repository, ...args], {encoding: 'utf8', maxBuffer: 1 << 28})
  // FIDELITY_STRIDE=k compares every k-th commit touching the pathspec, so each pair spans more change.
  const stride = Number(process.env.FIDELITY_STRIDE ?? 1)
  const touching = git('log', `-n${count * stride + 1}`, '--format=%H', '--', pathspec)
    .trim()
    .split('\n')
  const commits = touching.filter((_, index) => index % stride === 0).reverse()
  // Unpacked under FIDELITY_SCRATCH, type packages (`@types/node`) resolve from the node_modules above it.
  const scratch = mkdtempSync(path.join(process.env.FIDELITY_SCRATCH ?? tmpdir(), 'fidelity-'))
  const extracted: {commit: string; extraction?: Extraction; milliseconds?: number; error?: string}[] = []
  try {
    for (const commit of commits) {
      const root = path.join(scratch, commit.slice(0, 12))
      mkdirSync(root)
      execFileSync('sh', ['-c', `git -C "${repository}" archive ${commit} | tar -x -C "${root}"`])
      // FIDELITY_TSCONFIG stands in for a tsconfig that extends a preset the corpus would need installed.
      if (process.env.FIDELITY_TSCONFIG) writeFileSync(path.join(root, 'fidelity.tsconfig.json'), process.env.FIDELITY_TSCONFIG)
      try {
        const {extraction, milliseconds} = await extractTree(root, inputs)
        extracted.push({commit, extraction, milliseconds})
      } catch (error) {
        extracted.push({commit, error: error instanceof Error ? error.message.split('\n')[0] : String(error)})
      }
      rmSync(root, {recursive: true, force: true})
    }
  } finally {
    rmSync(scratch, {recursive: true, force: true})
  }
  const pairs = []
  for (let index = 1; index < extracted.length; index++) {
    const a = extracted[index - 1]!
    const b = extracted[index]!
    if (!a.extraction || !b.extraction) {
      pairs.push({commit: b.commit.slice(0, 12), error: a.error ?? b.error})
      continue
    }
    const result = compare(a.extraction, b.extraction)
    const subject = git('log', '-1', '--format=%s', b.commit).trim()
    pairs.push({
      commit: b.commit.slice(0, 12),
      subject,
      exports: result.exports,
      structured: result.structuredChanges.length + result.added.length + result.removed.length,
      declarationChanged: result.declarationChanged.length,
      rawChanged: result.rawChanged.length,
      residue: result.residue,
      rawResidue: result.rawResidue,
    })
  }
  const timings = extracted.flatMap(item => (item.milliseconds === undefined ? [] : [item.milliseconds]))
  console.log(
    JSON.stringify(
      {
        commits: commits.length,
        failures: extracted.filter(item => item.error).map(item => ({commit: item.commit.slice(0, 12), error: item.error})),
        meanMilliseconds: Math.round(timings.reduce((a, b) => a + b, 0) / Math.max(timings.length, 1)),
        pairs,
      },
      null,
      2,
    ),
  )
}

async function show(root: string, inputs: Record<string, unknown>) {
  const {extraction} = await extractTree(path.resolve(root), inputs)
  for (const entity of extraction.entities) {
    if (typeof entity.data?.[NORMALIZED_FIELD] !== 'string') continue
    console.log(`# ${entity.id}\n## raw\n${entity.data[RAW_FIELD]}\n## normalized\n${entity.data[NORMALIZED_FIELD]}\n`)
  }
}

/** The extraction's time with and without the declaration stage, best of three each. */
async function time(root: string, inputs: Record<string, unknown>) {
  const best = async (pipeline: () => Parameters<typeof run>[1]) => {
    const times: number[] = []
    for (let index = 0; index < 3; index++) {
      const analysisStarted = performance.now()
      const analysis = await analyze(contextFor(path.resolve(root), inputs))
      const runStarted = performance.now()
      await run(analysis, pipeline())
      times.push(performance.now() - analysisStarted, performance.now() - runStarted)
    }
    const totals = times.filter((_, index) => index % 2 === 0)
    const runs = times.filter((_, index) => index % 2 === 1)
    return {total: Math.round(Math.min(...totals)), stages: Math.round(Math.min(...runs))}
  }
  const without = await best(() => defaults())
  const withStage = await best(() => defaults().after(TYPESCRIPT_PUBLIC_API.MEMBERS, declarationStage()))
  console.log(JSON.stringify({without, with: withStage}))
}

const [mode, ...rest] = process.argv.slice(2)
if (mode === 'time') await time(rest[0]!, JSON.parse(rest[1] ?? '{}'))
else if (mode === 'show') await show(rest[0]!, JSON.parse(rest[1] ?? '{}'))
else if (mode === 'pair') await pair(rest[0]!, rest[1]!, JSON.parse(rest[2] ?? '{}'))
else if (mode === 'history') await history(path.resolve(rest[0]!), Number(rest[1]), rest[2]!, JSON.parse(rest[3] ?? '{}'))
else if (mode !== undefined) throw new Error(`Unknown mode ${mode}`)
