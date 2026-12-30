// Turns Billy's lines into mouth shapes, so his lips match the words.
// M closed (m, b, p, v) · S teeth (s, t, d, n) · E narrow (ee, i) · A wide (ah, ay) · O round (oh, oo, w)
export const MOUTHS = ['smile', 'M', 'S', 'E', 'A', 'O'];

const SOUNDS = {
  hi: 'AE', "i'm": 'AEM', billy: 'MESE',
  you: 'EO', have: 'AM', unpaid: 'ASMAES', bill: 'MES', bills: 'MES', still: 'SES', on: 'AS', the: 'SE', list: 'SES',
  good: 'SOS', job: 'SAM', keeping: 'SEMES', up: 'AM', with: 'OES', your: 'EO',
  due: 'SO', soon: 'SOS', i: 'AE', "can't": 'SAS', see: 'SE', right: 'OAES', now: 'SAO',
  add: 'AS', first: 'MOS', to: 'SO', get: 'SES', started: 'SAES',
};
const SMALL_NUMBERS = [
  'SEOO', 'OAS', 'SO', 'SOE', 'MO', 'MAEM', 'SES', 'SEMES', 'AES', 'SAES', 'SES', 'ESEMES', 'SOEM', 'SOSES',
  'MOSES', 'MEMSES', 'SESES', 'SEMESES', 'AESES', 'SAESES',
];
const TENS = ['', '', 'SOESE', 'SOSE', 'MOSE', 'MEMSE', 'SESE', 'SEMESE', 'AESE', 'SAESE'];
const UNKNOWN = 'SAES';

const SECONDS = { M: 0.07, S: 0.06, E: 0.1, A: 0.13, O: 0.12 };
const WORD_GAP = 0.03;
const COMMA_GAP = 0.14;
const SENTENCE_GAP = 0.34;

function soundsOf(word) {
  const plain = word.toLowerCase().replace(/[^a-z0-9']/g, '');
  if (!/^\d+$/.test(plain)) return SOUNDS[plain] || UNKNOWN;
  const number = Number(plain);
  if (number < 20) return SMALL_NUMBERS[number];
  if (number < 100) return TENS[Math.floor(number / 10)] + (number % 10 ? SMALL_NUMBERS[number % 10] : '');
  return UNKNOWN.repeat(2);
}

// Billy only praises when the bills are loaded and nothing is waiting.
export function billyStatus({ hasData, hasBills, unpaidCount, dueSoonCount }) {
  const bills = (count) => `bill${count === 1 ? '' : 's'}`;
  if (!hasData) return "I can't see your bills right now.";
  if (unpaidCount > 0) return `You have ${unpaidCount} unpaid ${bills(unpaidCount)} still on the list.`;
  if (dueSoonCount > 0) return `You have ${dueSoonCount} ${bills(dueSoonCount)} due soon.`;
  if (!hasBills) return 'Add your first bill to get started.';
  return 'Good job on keeping up with your bills!';
}

const round = (value) => Math.round(value * 1000) / 1000;

// Returns when each word starts, every mouth change, and how long the line takes.
export function planSpeech(text) {
  const words = [];
  const mouths = [];
  let time = 0;
  for (const word of text.split(' ')) {
    words.push(round(time));
    for (const shape of soundsOf(word)) {
      mouths.push({ at: round(time), shape });
      time += SECONDS[shape];
    }
    if (/[.!?]$/.test(word)) {
      mouths.push({ at: round(time), shape: 'smile' });
      time += SENTENCE_GAP;
    } else if (/,$/.test(word)) {
      mouths.push({ at: round(time), shape: 'M' });
      time += COMMA_GAP;
    } else {
      time += WORD_GAP;
    }
  }
  return { words, mouths, seconds: round(time) };
}

// The same plan as one CSS timing function: progress jumps from picture to
// picture along the strip of mouths, with no JavaScript running while he talks.
export function mouthTiming({ mouths, seconds }) {
  const stops = ['0 0%'];
  let previous = 0;
  for (const { at, shape } of mouths) {
    const position = round(MOUTHS.indexOf(shape) / MOUTHS.length);
    if (position === previous) continue;
    const percent = round((at / seconds) * 100);
    stops.push(`${previous} ${percent}%`, `${position} ${percent}%`);
    previous = position;
  }
  return `linear(${stops.join(', ')}, ${previous} 100%)`;
}
