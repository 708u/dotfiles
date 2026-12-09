// A row is kept when every word typed appears somewhere in its names, in any case.
export function filterTerms(filter: string): string[] {
  return filter.toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesTerms(terms: string[], names: string[]): boolean {
  const text = names.join(" ").toLowerCase();
  return terms.every((term) => text.includes(term));
}
