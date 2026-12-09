import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUrgency, isValidInput, withWho, AGE_BANDS, STAGES, CADENCES, STAGE_LABELS, AGE_LABELS, DEFAULT_INPUT } from '../../src/lib/urgency.ts';
import { FACT_IDS } from '../../src/lib/facts.ts';

const VISITS = { monthly: 6, quarterly: 3, unsure: 3 };
const WEEKDAYS = { monthly: 22, quarterly: 43, unsure: 43 };

function expected(who, age, stage, cadence) {
  const out = ['F6'];
  if (who === 'child' && stage === 'starting') out.push('F7');
  if (who === 'child' && age === '6-9') out.push('F7');
  if (who === 'child' && age === '13-17') out.push('F10', 'F11');
  if (who === 'me') out.push('F4', 'F5');
  if (stage !== 'starting') out.push('F8');
  if (who === 'child' && cadence === 'unsure') out.push('F9');
  return [...new Set(out)].slice(0, 3);
}

const rows = [];
for (const who of ['child', 'me'])
  for (const age of AGE_BANDS[who])
    for (const stage of STAGES)
      for (const cadence of CADENCES) rows.push({ who, age, stage, cadence });

test('table covers 45 combinations', () => {
  assert.equal(rows.length, 45);
});

for (const input of rows) {
  test(`buildUrgency ${JSON.stringify(input)}`, () => {
    const r = buildUrgency(input);
    assert.equal(r.guesswork.visits, VISITS[input.cadence]);
    assert.equal(r.guesswork.weekdaysBetweenVisits, WEEKDAYS[input.cadence]);
    assert.equal(r.daily.checkins, 364);
    assert.equal(r.daily.firstReportWeek, 3);
    assert.deepEqual(r.contextFactIds, expected(input.who, input.age, input.stage, input.cadence));
    for (const id of r.contextFactIds) assert.ok(FACT_IDS.includes(id));
  });
}

test('withWho resets age on change, keeps it otherwise, never mutates', () => {
  const start = { who: 'child', age: '13-17', stage: 'adjusting', cadence: 'quarterly' };
  assert.deepEqual(withWho(start, 'me'), { who: 'me', age: '18-25', stage: 'adjusting', cadence: 'quarterly' });
  assert.equal(withWho(start, 'child').age, '13-17');
  assert.notEqual(withWho(start, 'child'), start);
  assert.equal(start.who, 'child');
});

test('isValidInput rejects bad shapes', () => {
  assert.equal(isValidInput(null), false);
  assert.equal(isValidInput('x'), false);
  assert.equal(isValidInput({ who: 'me', age: '6-9', stage: 'starting', cadence: 'monthly' }), false);
  assert.equal(isValidInput({ who: 'child', age: '6-9', stage: 'later', cadence: 'monthly' }), false);
  assert.equal(isValidInput({ who: 'child', age: '6-9', stage: 'starting', cadence: 'weekly' }), false);
  assert.equal(isValidInput({ who: 'child', age: '6-9', stage: 'starting', cadence: 'monthly' }), true);
});

test('buildUrgency throws on invalid input and returns fresh arrays', () => {
  assert.throws(() => buildUrgency({ who: 'me', age: '6-9', stage: 'starting', cadence: 'monthly' }));
  const input = { who: 'child', age: '6-9', stage: 'starting', cadence: 'monthly' };
  const a = buildUrgency(input);
  a.guesswork.visitWeeks.push(99);
  assert.equal(buildUrgency(input).guesswork.visitWeeks.length, 6);
});

test('STAGE_LABELS has exactly the STAGES keys with unique non-empty strings', () => {
  assert.deepEqual(Object.keys(STAGE_LABELS).sort(), [...STAGES].sort());
  const vals = Object.values(STAGE_LABELS);
  for (const v of vals) assert.ok(typeof v === 'string' && v.length > 0);
  assert.equal(new Set(vals).size, vals.length);
});

test('AGE_LABELS covers every age band', () => {
  for (const age of [...AGE_BANDS.child, ...AGE_BANDS.me]) {
    assert.ok(typeof AGE_LABELS[age] === 'string' && AGE_LABELS[age].length > 0);
  }
});

test('DEFAULT_INPUT is valid and withWho resets age', () => {
  assert.deepEqual(DEFAULT_INPUT, { who: 'child', age: '6-9', stage: 'starting', cadence: 'monthly' });
  assert.equal(isValidInput(DEFAULT_INPUT), true);
  assert.equal(withWho(DEFAULT_INPUT, 'me').age, '18-25');
});
