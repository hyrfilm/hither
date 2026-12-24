/** A private Web Storage area backed by a Map. Reuse it to reopen a namespace. */
export function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key(index: number) { return [...values.keys()][index] ?? null; },
    getItem(key: string) { return values.get(String(key)) ?? null; },
    setItem(key: string, value: string) { values.set(String(key), String(value)); },
    removeItem(key: string) { values.delete(String(key)); },
    clear() { values.clear(); },
  };
}
