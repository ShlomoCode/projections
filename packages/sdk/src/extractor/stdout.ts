// Writing a document to stdout whole, before anything else happens: an extractor may exit right after, as fail() does,
// and a write still queued on a pipe would be cut off.
import {writeSync} from 'node:fs'

/** Whether `error` says the pipe is full for now and the write should be tried again. */
const busy = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'EAGAIN'

/** Writes all of `text` to the file descriptor `fd` before it returns, waiting out a pipe that is full for now. */
export function writeAll(fd: number, text: string): void {
  const bytes = Buffer.from(text, 'utf8')
  let offset = 0
  while (offset < bytes.length) {
    try {
      offset += writeSync(fd, bytes, offset)
    } catch (error) {
      if (!busy(error)) throw error
    }
  }
}
