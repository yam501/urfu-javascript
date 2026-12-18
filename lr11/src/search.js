import { readFile, readdir } from 'node:fs/promises';

const skip = new Set('как где когда какой какая какое какие сколько что для или это его при чем чего мне про есть открыть найти узнать'.split(' '));

function terms(text) {
  const words = text.toLowerCase().replaceAll('ё', 'е').match(/[а-яa-z0-9]+/g) || [];
  return new Set(words.filter(w => w.length >= 3 && !skip.has(w))
    .map(w => /^[а-я]+$/.test(w) ? w.slice(0, 5) : w));
}

export async function buildSearch(folder) {
  const chunks = [];
  const frequency = new Map();
  for (const file of (await readdir(folder)).sort()) {
    if (!/\.(md|txt)$/i.test(file)) continue;
    const text = await readFile(folder + '/' + file, 'utf8');
    let number = 0;
    for (const paragraph of text.split(/\r?\n\s*\n/)) {
      for (let start = 0; start < paragraph.length; start += 700) {
        const content = paragraph.slice(start, start + 800).trim();
        if (content) {
          const words = terms(content);
          for (const word of words) frequency.set(word, (frequency.get(word) || 0) + 1);
          chunks.push({ file, number: ++number, content, words });
        }
        if (start + 800 >= paragraph.length) break;
      }
    }
  }

  return function search(question) {
    const query = terms(question);
    const matches = [];
    for (const { words, ...source } of chunks) {
      let score = 0;
      for (const word of query) {
        if (words.has(word)) {
          const weight = /^[a-z]/.test(word) ? 2 : 1;
          score += weight * Math.log(1 + chunks.length / frequency.get(word));
        }
      }
      if (score > 0) matches.push({ score, source });
    }
    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, 3).filter(m => m.score >= matches[0].score / 2).map(m => m.source);
  };
}
