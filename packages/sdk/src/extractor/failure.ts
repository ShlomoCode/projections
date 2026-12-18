// A failure's summary (docs/contracts/extractors.md#failures-and-warnings): what an error the extractor didn't catch
// says, its causes' messages joined as the other SDKs join them, which report.ts writes as the failure report.
import {MAX_FAILURE_CAUSES} from './constants.ts'
import {say} from './messages.ts'

/** What a thrown value says: an error's message, a string itself, a number or the like as written, anything else as JSON. */
function messageOf(thrown: unknown): string {
  if (thrown instanceof Error) return thrown.message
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
 * as the Rust SDK joins an error's chain; the shared words when they say nothing.
 */
export function failureSummary(error: unknown): string {
  const parts: string[] = []
  let at: unknown = error
  for (let depth = 0; at !== undefined && at !== null && depth < MAX_FAILURE_CAUSES; depth++) {
    const message = messageOf(at).trim()
    if (message && !parts.includes(message)) parts.push(message)
    at = at instanceof Error ? at.cause : undefined
  }
  return parts.length ? parts.join(': ') : say('extractorFailed')
}
