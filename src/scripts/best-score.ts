// The games' best scores, kept in the browser.
export function getBest(key: string) {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0; // storage is off
  }
}

/** Keeps a score if it beats the best; returns the best there was before it */
export function keepBest(key: string, score: number) {
  const before = getBest(key);
  try {
    if (score > before) localStorage.setItem(key, String(score));
  } catch {
    // Not kept, then
  }
  return before;
}
