import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mouthTiming, planSpeech } from '../src/lib/speech.js';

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

test('Billy knows every word of both lines he says on Home', () => {
  const source = readFileSync(new URL('../src/lib/speech.js', import.meta.url), 'utf8');
  const lines = `${LINE} You have 1 unpaid bill still on the list. Good job on keeping up with your bills!`;
  for (const word of lines.toLowerCase().replace(/[.,!]/g, '').split(' ').filter((item) => !/^\d+$/.test(item))) {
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
