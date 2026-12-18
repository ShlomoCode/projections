// A failure's summary (docs/contracts/extractors.md#failures-and-warnings): what an error the extractor didn't catch
// says, its causes' messages joined as the other SDKs join them, which report.ts writes as the failure report.
import {isNativeError} from 'node:util/types'
import {MAX_FAILURE_CAUSES, MAX_SUMMARY_CHARS} from './constants.ts'
import {say} from './messages.ts'

/** Whether `thrown` is an error, made in this realm or another, such as a `node:vm` context's. */
export const isError = (thrown: unknown): thrown is Error => isNativeError(thrown) || thrown instanceof Error

/**
 * `text` cut to at most `MAX_SUMMARY_CHARS` characters, with an ellipsis, so a failure report stays well inside the
 * runner's bound. A cut inside a word keeps none of that word: a URL cut before its `@host` would keep credentials no
 * redaction can recognise.
 */
function bounded(text: string): string {
  const characters = Array.from(text)
  if (characters.length <= MAX_SUMMARY_CHARS) return text
  let end = MAX_SUMMARY_CHARS
  while (end > 0 && !/\s/u.test(characters[end] ?? ' ')) end--
  return `${characters.slice(0, end).join('').trimEnd()}…`
}

/** What a thrown value says: an error's message, a string itself, a number or the like as written, anything else as JSON. */
function messageOf(thrown: unknown): string {
  // An error's message, when it's a string: one built by hand can hold anything.
  if (isError(thrown)) return typeof thrown.message === 'string' ? thrown.message : ''
  if (typeof thrown === 'string') return thrown
  if (typeof thrown === 'number' || typeof thrown === 'boolean' || typeof thrown === 'bigint') return `${thrown}`
  if (typeof thrown === 'symbol' || typeof thrown === 'function') return thrown.toString()
  try {
    // Undefined for a value JSON has no text for, such as an object whose `toJSON()` returns nothing.
    const text = JSON.stringify(thrown) as string | undefined
    return text ?? ''
  } catch {
    // A cyclic object has no JSON text: the summary then says the extractor failed.
    return ''
  }
}

/**
 * A failure's summary: the error's message, then each of its causes' (`cause`), outermost first and joined with `: `,
 * as the Rust SDK joins an error's chain, cut to `MAX_SUMMARY_CHARS` characters; the shared words when they say nothing.
 */
export function failureSummary(error: unknown): string {
  const parts: string[] = []
  let at: unknown = error
  for (let depth = 0; at !== undefined && at !== null && depth < MAX_FAILURE_CAUSES; depth++) {
    const message = messageOf(at).trim()
    if (message && !parts.includes(message)) parts.push(message)
    at = isError(at) ? at.cause : undefined
  }
  return parts.length ? bounded(parts.join(': ')) : say('extractorFailed')
}
