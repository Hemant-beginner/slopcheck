'use strict';

// Optimal string alignment distance (Damerau-Levenshtein).
// Counts insert, delete, replace and swap of two neighbouring letters as one edit each.
function distance(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);
  const d = [];
  for (let i = 0; i <= m; i++) { d[i] = [i]; }
  for (let j = 0; j <= n; j++) { d[0][j] = j; }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function normalise(name) {
  return String(name).toLowerCase().replace(/[._-]+/g, '-');
}

// Nearest known-popular name within maxDistance. Names are compared with
// separators flattened so `cross_env` and `cross-env` count as the same word.
function nearest(name, popular, maxDistance = 2) {
  const target = normalise(name);
  let best = null;
  for (const entry of popular) {
    const candidate = normalise(entry.name);
    if (Math.abs(candidate.length - target.length) > maxDistance) continue;
    const d = distance(target, candidate);
    if (d === 0 || d > maxDistance) continue;
    if (!best || d < best.distance || (d === best.distance && entry.weekly > best.weekly)) {
      best = { name: entry.name, weekly: entry.weekly || 0, distance: d };
    }
  }
  return best;
}

// The n closest popular names, closest first, then by downloads.
function nearestN(name, popular, n = 3, maxDistance = 3) {
  const target = normalise(name);
  const found = [];
  for (const entry of popular) {
    const candidate = normalise(entry.name);
    if (Math.abs(candidate.length - target.length) > maxDistance) continue;
    const d = distance(target, candidate);
    if (d === 0 || d > maxDistance) continue;
    found.push({ name: entry.name, weekly: entry.weekly || 0, distance: d });
  }
  found.sort((a, b) => a.distance - b.distance || b.weekly - a.weekly);
  return found.slice(0, n);
}

module.exports = { distance, nearest, nearestN, normalise };
