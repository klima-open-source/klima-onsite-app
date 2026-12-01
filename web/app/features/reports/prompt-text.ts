/**
 * Text on its way to and from Claude. What the resident said goes in fenced as
 * data; what Claude writes back comes out on one line and within a length.
 */

/**
 * A resident's text, unable to close the data tags around it. The angle
 * brackets go entirely rather than the tags alone: removing a tag can join
 * the pieces around it into a new one (`</dic</dictado>tado>`), and no tag can
 * be spelled without them.
 */
export function asPromptData(text: string): string {
  return text.replace(/[<>]/g, '').trim()
}

/**
 * Claude's text on one line, cut to `max` characters — with an ellipsis when it
 * ran over. The cut falls between code points, never inside an emoji: half of
 * one is text the database refuses. `max` counts UTF-16 units, as the schemas
 * do, which is never fewer than the database's characters.
 */
export function clipReply(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  let clipped = ''
  for (const char of Array.from(clean)) {
    if (clipped.length + char.length > max - 1) break
    clipped += char
  }
  return `${clipped.trimEnd()}…`
}
