// The base's custom renderers in a pull request's comparison (compare/action.yml): which may draw, staged by
// resolve.mjs from the base artifact, and which draws each projection, with what the comment says about it. Only the
// base branch's push run supplies a renderer, and only when it granted trust (docs/design/renderers-from-source.md).
import {mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs'
import path from 'node:path'
import {artifactContract} from '../artifact-contract.generated.mjs'
import {rendererCopy} from '../artifact.mjs'
import {sha256} from '../lib.mjs'

/** Where resolve.mjs stages the base's custom renderers as bundle directories, for render.mjs. */
export const renderersDirectory = 'renderers'
/** The manifest version from which an artifact carries its custom renderers. */
const renderersSince = artifactContract.renderer.since

/** Whether one renderer `entry` of the base `manifest` may draw, else why not (`rendererStates`). */
function rendererState(manifest, entry, enabled) {
  if (entry.status !== 'built') return {problem: entry.diagnostics?.[0]?.message ?? "it wasn't built"}
  if (!enabled) return {off: true}
  if (manifest.subject?.kind !== 'push') return {problem: "the base was projected by a pull request's run, not the base branch's push run"}
  if (manifest.trust !== true) return {untrusted: true}
  if (!entry.document) return {problem: "it was built against shared runtimes, which this comparison doesn't compose yet"}
  return {draw: true}
}

/**
 * Whether each custom renderer the base artifact lists may draw the comparison, by its repository path: `draw` when it
 * may, else why not (`off`, `untrusted` or a `problem`), with its `title` and the digest of its sources (`inputs`).
 * Only the base branch's push run supplies a renderer, and only when that run granted trust (`trust: true`): it's code
 * a maintainer merged, and nothing from the pull request's run ever draws (docs/design/renderers-from-source.md).
 * `enabled` is the custom-renderers input.
 */
export function rendererStates(manifest, enabled) {
  const states = {}
  if (!manifest || !(manifest.version >= renderersSince)) return states
  for (const entry of manifest.renderers ?? []) {
    const known = {
      ...(typeof entry.inputs === 'string' ? {inputs: entry.inputs} : {}),
      ...(typeof entry.manifest?.title === 'string' ? {title: entry.manifest.title} : {}),
    }
    states[entry.path] = {...known, ...rendererState(manifest, entry, enabled)}
  }
  return states
}

/**
 * Which renderer draws a projection's images and pages, and what its comment notes say about it: the base's renderer,
 * staged in `directory`, when its state lets it draw (`rendererStates`), else the built-in renderer for the schema, with
 * why. `base` and `head` are the projection's manifest entries, `heads` the head artifact's renderers by path (their
 * `inputs`) and `revision` the base commit.
 */
export function rendererChoice({base, head, states, heads, revision}) {
  const basePath = base?.renderer
  const headPath = head?.renderer
  if (!basePath) {
    return headPath
      ? {notes: [`This pull request adds the custom renderer ${headPath}; the built-in renderer draws it until it's merged.`]}
      : {notes: []}
  }
  const state = states[basePath]
  const named = state?.title ?? basePath
  if (!state || state.off) return {notes: []}
  if (state.problem) return {notes: [`The base's renderer ${named} didn't draw, so the built-in renderer does: ${state.problem}`]}
  if (state.untrusted) {
    return {
      notes: [
        `The base branch's run didn't grant trust (trust: true), so the built-in renderer draws in place of the repository's renderer ${named}.`,
      ],
    }
  }
  if (!state.directory) return {notes: []}
  const notes = [`Drawn by this repository's renderer, ${named}, as merged at ${revision.slice(0, 7)}.`]
  const changed = headPath !== basePath || (heads[headPath]?.inputs && state.inputs && heads[headPath].inputs !== state.inputs)
  if (headPath && changed) {
    notes.push(
      `This pull request changes the renderer ${headPath}; its changes draw once it's merged (projections compare --trust shows them locally).`,
    )
  }
  return {directory: state.directory, notes}
}
/**
 * The base's custom renderers that may draw (`rendererStates`), staged as bundle directories (index.html, renderer.json
 * and their notices) from the base artifact's files, each checked against the SHA-256 and size its manifest lists: a
 * file that doesn't match leaves the built-in renderer drawing, saying so. `inputs` is the directory render.mjs reads,
 * the base artifact under its `base/`; `enabled` the custom-renderers input.
 */
export function stageRenderers(manifest, inputs, enabled) {
  const states = rendererStates(manifest, enabled)
  for (const [index, entry] of (manifest?.renderers ?? []).entries()) {
    const state = states[entry.path]
    if (!state?.draw) {
      continue
    }
    delete state.draw
    const read = (kind, file) => {
      const location = path.join(inputs, 'base', rendererCopy(kind, file.sha256))
      // The manifest's size is checked against the contract's before reading, and the file's against both.
      const maximum = artifactContract.renderer.files[kind].maxBytes
      if (!(file.bytes <= maximum) || statSync(location).size !== file.bytes) {
        throw new Error(`its ${kind} is larger than the ${maximum} bytes an artifact may carry, or than its manifest says`)
      }
      const bytes = readFileSync(location)
      if (sha256(bytes) !== file.sha256 || bytes.length !== file.bytes) {
        throw new Error(`its ${kind} doesn't match the base artifact's manifest`)
      }
      return bytes
    }
    try {
      const files = {
        'index.html': read('document', entry.document),
        'renderer.json': Buffer.from(JSON.stringify(entry.manifest)),
        ...(entry.notices ? {'THIRD_PARTY_NOTICES.txt': read('notices', entry.notices)} : {}),
      }
      const directory = path.join(renderersDirectory, String(index))
      mkdirSync(path.join(inputs, directory), {recursive: true})
      for (const [name, bytes] of Object.entries(files)) writeFileSync(path.join(inputs, directory, name), bytes)
      state.directory = directory
    } catch (error) {
      state.problem = error instanceof Error && error.code !== 'ENOENT' ? error.message : "its files aren't in the base artifact"
    }
  }
  return states
}
