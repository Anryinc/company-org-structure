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
