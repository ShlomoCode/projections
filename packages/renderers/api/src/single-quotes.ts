// Whether a single quote in a signature opens a string or writes a lifetime.

/**
 * What can come before a single-quoted string (`= ''`, `Literal['a', 'b']`, `value: 'a,b'`): a lifetime follows anything
 * else (`&'a`, `+ 'a`), or a `,` or `:` inside a generic (`<'a, 'b>`, `<T: 'static>`).
 */
const beforeString = /[=([{,:]/u

/** The last non-space character before `at`. */
const previousCharacter = (text: string, at: number): string => text.slice(0, at).trimEnd().at(-1) ?? ''

/**
 * Whether a `'` at `at` opens a string: after `=`, an opening bracket, or a `,` or `:` outside a generic, with a `'` after
 * it on its line. Anywhere else it is a lifetime (`&'a str`, `<'a, 'b>`, `<T: 'static>`).
 */
export function opensString(text: string, at: number, innermost: string | undefined): boolean {
  const previous = previousCharacter(text, at)
  if (!beforeString.test(previous) || ((previous === ',' || previous === ':') && innermost === '<')) return false
  const end = text.indexOf("'", at + 1)
  return end > at && !text.slice(at + 1, end).includes('\n')
}
