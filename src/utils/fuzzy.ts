export interface FuzzyResult {
  score: number;
  matches: number[];
}

const WORD_START_BONUS = 8;
const CONSECUTIVE_BONUS = 5;
const BASE = 1;

/** Lowercase base character (no diacritics) for each original index. */
function foldChars(s: string): string[] {
  return Array.from({ length: s.length }, (_, i) => {
    const f = s[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    return f.length > 0 ? f[0] : s[i].toLowerCase();
  });
}

function isWordStart(text: string, j: number): boolean {
  if (j === 0) return true;
  const prev = text[j - 1];
  if (" .-_/".includes(prev)) return true;
  const cur = text[j];
  return prev !== prev.toUpperCase() && cur !== cur.toLowerCase();
}

/**
 * Case/accent-insensitive subsequence match. Picks the best-scoring alignment.
 * `matches` are indices into the original `text`.
 */
export function fuzzyScore(query: string, text: string): FuzzyResult | null {
  const q = foldChars(query);
  const t = foldChars(text);
  const n = t.length;
  const m = q.length;
  if (m === 0) return { score: 0, matches: [] };
  if (m > n) return null;

  // dp[i][j]: best score with q[i] matched at t[j]; -Infinity if impossible.
  const NEG = -Infinity;
  const dp: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(NEG));
  const from: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(-1));

  for (let i = 0; i < m; i++) {
    for (let j = i; j < n; j++) {
      if (t[j] !== q[i]) continue;
      const own = BASE + (isWordStart(text, j) ? WORD_START_BONUS : 0);
      if (i === 0) {
        dp[i][j] = own - j * 0.01; // slight preference for earlier matches
        continue;
      }
      let best = NEG;
      let bestK = -1;
      for (let k = i - 1; k < j; k++) {
        if (dp[i - 1][k] === NEG) continue;
        const v = dp[i - 1][k] + (k === j - 1 ? CONSECUTIVE_BONUS : 0);
        if (v > best) {
          best = v;
          bestK = k;
        }
      }
      if (bestK >= 0) {
        dp[i][j] = best + own;
        from[i][j] = bestK;
      }
    }
  }

  let endJ = -1;
  let bestScore = NEG;
  for (let j = 0; j < n; j++) {
    if (dp[m - 1][j] > bestScore) {
      bestScore = dp[m - 1][j];
      endJ = j;
    }
  }
  if (endJ < 0) return null;

  const matches = new Array<number>(m);
  let j = endJ;
  for (let i = m - 1; i >= 0; i--) {
    matches[i] = j;
    j = from[i][j];
  }
  return { score: bestScore, matches };
}

export function fuzzyFilter<T>(
  items: T[],
  query: string,
  getText: (t: T) => string,
): Array<{ item: T; score: number; matches: number[] }> {
  const out: Array<{ item: T; score: number; matches: number[]; idx: number }> = [];
  items.forEach((item, idx) => {
    const r = fuzzyScore(query, getText(item));
    if (r) out.push({ item, score: r.score, matches: r.matches, idx });
  });
  out.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return out.map(({ item, score, matches }) => ({ item, score, matches }));
}
