import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { billyStatus, mouthTiming, planSpeech } from '../src/lib/speech.js';

const LINE = "Hi, I'm Billy! You have 10 unpaid bills still on the list.";
const shapesFor = (plan, text, word) => {
  const index = text.split(' ').indexOf(word);
  const end = plan.words[index + 1] ?? plan.seconds;
  return plan.mouths.filter(({ at }) => at >= plan.words[index] && at < end).map(({ shape }) => shape).join('');
};

test('Billy closes his mouth for b and p and opens it for vowels', () => {
  const plan = planSpeech(LINE);
  assert.equal(shapesFor(plan, LINE, 'bills'), 'MES');
  assert.equal(shapesFor(plan, LINE, 'unpaid'), 'ASMAES');
  assert.equal(shapesFor(plan, LINE, '10'), 'SES');
});

test('Billy speaks at a natural pace and ends on a smile', () => {
  const plan = planSpeech(LINE);
  assert.equal(plan.words.length, LINE.split(' ').length);
  assert.ok(plan.seconds > 3 && plan.seconds < 5, `took ${plan.seconds}s`);
  assert.equal(plan.mouths.at(-1).shape, 'smile');
});

test('Billy can say any bill count, and an unknown word never breaks him', () => {
  for (const count of [0, 1, 9, 13, 20, 21, 57, 99, 100, 1234]) {
    const plan = planSpeech(`You have ${count} unpaid bills, surprise!`);
    assert.ok(plan.mouths.every(({ at, shape }) => Number.isFinite(at) && 'smile,M,S,E,A,O'.includes(shape)));
  }
});

test('the mouth timing only ever moves forward', () => {
  const percents = [...mouthTiming(planSpeech(LINE)).matchAll(/ ([\d.]+)%/g)].map((match) => Number(match[1]));
  assert.deepEqual(percents, [...percents].sort((a, b) => a - b));
  assert.equal(percents.at(-1), 100);
});

const situation = { hasData: true, hasBills: true, unpaidCount: 0, dueSoonCount: 0 };
const LINES = {
  "I can't see your bills right now.": { hasData: false, hasBills: false },
  'You have 1 unpaid bill still on the list.': { unpaidCount: 1, dueSoonCount: 3 },
  'You have 12 unpaid bills still on the list.': { unpaidCount: 12 },
  'You have 1 bill due soon.': { dueSoonCount: 1 },
  'Add your first bill to get started.': { hasBills: false },
  'Good job on keeping up with your bills!': {},
};

test('Billy praises only when the bills are loaded and nothing is waiting', () => {
  for (const [line, change] of Object.entries(LINES)) assert.equal(billyStatus({ ...situation, ...change }), line);
});

test('Billy knows every word of every line he says on Home', () => {
  const source = readFileSync(new URL('../src/lib/speech.js', import.meta.url), 'utf8');
  const words = Object.keys(LINES).join(' ').toLowerCase().replace(/[.,!]/g, '').split(' ').filter((word) => !/^\d+$/.test(word));
  for (const word of [...words, 'hi', "i'm", 'billy']) {
    assert.match(source, new RegExp(`(^|[\\s"])${word}"?: '`, 'm'), `no mouth shapes for "${word}"`);
  }
});

test('the walking scenes never queue two animations on one element', () => {
  const css = ['../src/index.css', '../src/billy-walk.css']
    .map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');
  const queued = [...css.matchAll(/animation(?:-name)?:([^;]*billy-[^;]*);/g)]
    .map((match) => match[1].match(/billy-[a-z-]+/g))
    .filter((names) => names.length > 1);
  assert.deepEqual(queued, [], 'Safari draws only the last of two queued animations');
});
