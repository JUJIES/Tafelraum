// The unified Mac release channel starts at 1.0.0. Earlier notes mix several editions.
export function releaseHistory(notes: Record<string, string[]>, version: string) {
  const versions = new Intl.Collator("en", {numeric: true});
  return Object.entries(notes)
    .filter(([key]) => /^[1-9]\d*\.\d+\.\d+$/.test(key) && versions.compare(key, version) <= 0)
    .sort(([a], [b]) => versions.compare(b, a));
}
