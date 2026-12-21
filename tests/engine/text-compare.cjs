// SPDX-License-Identifier: GPL-3.0-or-later
// GoftarNevis engine tests — Persian text normalization + word-overlap similarity.
'use strict';

function normWords(s) {
  return String(s)
    .replace(/\u064A|\u0649/g, '\u06CC') // Arabic yeh / alef maksura -> Persian yeh
    .replace(/\u0643/g, '\u06A9') // Arabic kaf -> Persian keheh
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '') // ZWNJ / ZWJ / bidi marks
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // harakat / tatweel
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ') // punctuation
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

// Bag-of-words overlap: shared tokens (with multiplicity) / longer side.
function wordOverlap(a, b) {
  const bag = new Map();
  for (const w of a) bag.set(w, (bag.get(w) || 0) + 1);
  let hit = 0;
  for (const w of b) {
    const n = bag.get(w) || 0;
    if (n > 0) {
      hit++;
      bag.set(w, n - 1);
    }
  }
  return { hit, ratio: hit / Math.max(a.length, b.length, 1), refWords: a.length, hypWords: b.length };
}

module.exports = { normWords, wordOverlap };
