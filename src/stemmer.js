'use strict';

/**
 * Porter stemmer (Porter, 1980) — the classic suffix-stripping algorithm.
 * Implemented from the original paper's five steps so the engine has zero
 * dependencies. Words are stemmed identically at index and query time,
 * which is what makes "running" match "runs".
 */

const VOWEL = /[aeiou]/;

/** True when the character at index i is a consonant (y counts as a vowel
 *  when preceded by a consonant, and as a consonant otherwise). */
function isConsonant(word, i) {
  const ch = word[i];
  if (VOWEL.test(ch)) return false;
  if (ch === 'y') {
    if (i === 0) return true;
    return !isConsonant(word, i - 1);
  }
  return true;
}

/** Porter's measure m: the number of vowel-consonant sequences. */
function measure(word) {
  let m = 0;
  let i = 0;
  const n = word.length;
  while (i < n && isConsonant(word, i)) i += 1;
  while (i < n) {
    while (i < n && !isConsonant(word, i)) i += 1;
    if (i >= n) break;
    m += 1;
    while (i < n && isConsonant(word, i)) i += 1;
  }
  return m;
}

function containsVowel(word) {
  for (let i = 0; i < word.length; i += 1) {
    if (!isConsonant(word, i)) return true;
  }
  return false;
}

function endsDoubleConsonant(word) {
  if (word.length < 2) return false;
  const a = word[word.length - 1];
  const b = word[word.length - 2];
  return a === b && isConsonant(word, word.length - 1);
}

function endsCvc(word) {
  if (word.length < 3) return false;
  const c1 = word[word.length - 3];
  const v = word[word.length - 2];
  const c2 = word[word.length - 1];
  if (!isConsonant(word, word.length - 3) && VOWEL.test(c1)) return false;
  if (isConsonant(word, word.length - 3) && !isConsonant(word, word.length - 2)
      && isConsonant(word, word.length - 1)
      && !'wxy'.includes(c2)) return true;
  return false;
}

function step1a(word) {
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('ies')) return word.slice(0, -2);
  if (word.endsWith('ss')) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

function step1b(word) {
  let flag = false;
  if (word.endsWith('eed')) {
    if (measure(word.slice(0, -3)) > 0) return word.slice(0, -1);
    return word;
  }
  if (word.endsWith('ed') && containsVowel(word.slice(0, -2))) {
    word = word.slice(0, -2);
    flag = true;
  } else if (word.endsWith('ing') && containsVowel(word.slice(0, -3))) {
    word = word.slice(0, -3);
    flag = true;
  }
  if (!flag) return word;
  if (word.endsWith('at') || word.endsWith('bl') || word.endsWith('iz')) {
    return `${word}e`;
  }
  if (endsDoubleConsonant(word) && !'lsz'.includes(word[word.length - 1])) {
    return word.slice(0, -1);
  }
  if (measure(word) === 1 && endsCvc(word)) return `${word}e`;
  return word;
}

function step1c(word) {
  if (word.endsWith('y') && containsVowel(word.slice(0, -1))) {
    return `${word.slice(0, -1)}i`;
  }
  return word;
}

const STEP2 = [
  ['ational', 'ate'], ['tional', 'tion'], ['enci', 'ence'],
  ['anci', 'ance'], ['izer', 'ize'], ['bli', 'ble'], ['alli', 'al'],
  ['entli', 'ent'], ['eli', 'e'], ['ousli', 'ous'], ['ization', 'ize'],
  ['ation', 'ate'], ['ator', 'ate'], ['alism', 'al'], ['iveness', 'ive'],
  ['fulness', 'ful'], ['ousness', 'ous'], ['aliti', 'al'],
  ['iviti', 'ive'], ['biliti', 'ble'], ['logi', 'log'],
];

const STEP3 = [
  ['icate', 'ic'], ['ative', ''], ['alize', 'al'], ['iciti', 'ic'],
  ['ical', 'ic'], ['ful', ''], ['ness', ''],
];

const STEP4 = [
  'al', 'ance', 'ence', 'er', 'ic', 'able', 'ible', 'ant', 'ement',
  'ment', 'ent', 'ion', 'ou', 'ism', 'ate', 'iti', 'ous', 'ive', 'ize',
];

function applyStep(word, pairs) {
  for (const [suffix, replacement] of pairs) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if (measure(stem) > 0) return stem + replacement;
      return word;
    }
  }
  return word;
}

function step4(word) {
  for (const suffix of STEP4) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if (measure(stem) > 1) {
        if (suffix === 'ion') {
          const last = stem[stem.length - 1];
          if (last === 's' || last === 't') return stem;
          return word;
        }
        return stem;
      }
      return word;
    }
  }
  return word;
}

function step5(word) {
  if (word.endsWith('e')) {
    const stem = word.slice(0, -1);
    if (measure(stem) > 1) return stem;
    if (measure(stem) === 1 && !endsCvc(stem)) return stem;
    return word;
  }
  if (word.endsWith('ll') && measure(word) > 1) return word.slice(0, -1);
  return word;
}

/** Stem a single lowercase word. Short words are returned unchanged. */
function stem(word) {
  if (typeof word !== 'string' || word.length < 3) return word;
  let w = word.toLowerCase();
  w = step1a(w);
  w = step1b(w);
  w = step1c(w);
  w = applyStep(w, STEP2);
  w = applyStep(w, STEP3);
  w = step4(w);
  w = step5(w);
  return w;
}

module.exports = { stem };
