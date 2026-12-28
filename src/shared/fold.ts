/** Case-fold Russian and Latin text so search does not depend on SQLite's ASCII-only lower(). */
export function fold(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("ru-RU")
    .replaceAll("ё", "е");
}

/** LIKE pattern that treats %, _ and the escape marker as literals. */
export function toLikePattern(raw: string): string {
  const folded = fold(raw);
  const escaped = folded.replace(/[!%_]/g, (ch) => `!${ch}`);
  return `%${escaped}%`;
}

/** True when `haystack` contains `needle` after the same folding the server uses. */
export function foldedIncludes(haystack: string, needle: string): boolean {
  const query = fold(needle);
  if (!query) return false;
  return fold(haystack).includes(query);
}
