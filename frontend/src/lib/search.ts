/** True when every word of the query starts some word of the text. */
export const matches = (query: string, text: string): boolean => {
  const words = text.toLowerCase().split(/\W+/)
  return query.toLowerCase().split(/\W+/).filter(Boolean).every((q) => words.some((w) => w.startsWith(q)))
}
