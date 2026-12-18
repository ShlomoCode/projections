// Cutting a diagnostic the CLI shared to fit: an extraction's failure is its envelope, its summary followed by its
// first error's location and code and where the run's log is. A cut that kept only the start would drop those, so a
// shortened message keeps its start and its end and cuts the summary in between.

/** How many characters of a message's start `shortened` keeps: enough to say what failed. */
export const shortenedStart = 100

/**
 * `message` in at most `length` characters: whole when it fits, else its first `shortenedStart` characters and its end
 * around an ellipsis.
 * @param {string} message
 * @param {number} length
 */
export function shortened(message, length) {
  const characters = [...message]
  if (characters.length <= length) return message
  const start = Math.min(shortenedStart, length - 1)
  const end = length - start - 1
  const tail = end > 0 ? characters.slice(-end).join('') : ''
  return `${characters.slice(0, start).join('')}…${tail}`
}
