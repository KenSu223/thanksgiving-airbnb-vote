// node --test worker/projects/projects.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, DEFAULT_PROJECT, projectOfLeg, dateLabel, datesError, nightsBetween } from '../../web/src/lib/projects.js';
import { TRIPS, docKey, projectOf, tripOf } from '../config/trips.js';
import { membersOf, isMember, settingsOf } from './store.js';

test('every leg belongs to exactly one project, and every project leg is configured', () => {
  for (const [key, P] of Object.entries(PROJECTS)) for (const leg of P.legs) {
    assert.ok(TRIPS[leg], leg + ' is configured');
    assert.equal(TRIPS[leg].project, key);
    assert.equal(projectOfLeg(leg), key);
  }
  for (const leg of Object.keys(TRIPS)) assert.ok(projectOfLeg(leg), leg + ' has a project');
  assert.equal(new Set(Object.values(TRIPS).map(t => t.kvKey)).size, Object.keys(TRIPS).length, 'no two legs share a storage key');
});

test('the first project keeps the storage keys from before projects', () => {
  assert.equal(docKey('split', DEFAULT_PROJECT), 'split:v1');
  assert.equal(docKey('split', undefined), 'split:v1');
  assert.equal(docKey('split', 'dallas'), 'split:dallas:v1');
  assert.equal(docKey('split', 'nowhere'), 'split:v1');
  assert.equal(TRIPS.nov26.kvKey, 'state:v1');
});

test('which project a request is for', () => {
  const u = q => new URL('http://x/api/split' + q);
  assert.equal(projectOf(u('?p=dallas')), 'dallas');
  assert.equal(projectOf(u('')), DEFAULT_PROJECT);
  assert.equal(projectOf(u('?p=-')), DEFAULT_PROJECT);
  assert.equal(projectOf(u('?p=__proto__')), DEFAULT_PROJECT);
  assert.equal(tripOf('nope').key, 'nov26');
});

test('date labels and checks', () => {
  assert.equal(dateLabel('2026-12-24', '2026-12-27'), '12月24–27');
  assert.equal(dateLabel('2026-12-30', '2027-01-02'), '12月30–1月2');
  assert.equal(nightsBetween('2026-12-30', '2027-01-02'), 3);
  assert.equal(datesError('2026-12-24', '2026-12-27'), '');
  assert.ok(datesError('2026-12-27', '2026-12-27'));
  assert.ok(datesError('2026-12-27', '2026-12-24'));
  assert.ok(datesError('2026-13-45', '2026-12-24'));
  assert.ok(datesError('', ''));
  assert.ok(datesError('2026-01-01', '2026-06-01'));
});

test('members are accounts on the record; a name without an account is not one', () => {
  const users = [{ name: 'Ann' }, { name: 'Bob' }, { name: 'Cat' }];
  const record = { members: ['bob', 'Zed', 'Ann'], log: [] };
  assert.deepEqual(membersOf(users, record).map(u => u.name), ['Ann', 'Bob']);
  assert.ok(isMember(record, 'ANN'));
  assert.ok(!isMember(record, 'Cat'));
});

test('dates: from the record for a project set up in the app, from the legs otherwise', () => {
  assert.deepEqual(settingsOf('denver', { members: [] }), { checkIn: '2026-11-25', checkOut: '2026-11-29', voteEndsAt: null });
  assert.equal(settingsOf('dallas', { members: [] }).checkIn, PROJECTS.dallas.checkIn);
  assert.deepEqual(settingsOf('dallas', { members: [], checkIn: '2026-12-20', checkOut: '2026-12-22', voteEndsAt: 'x' }), { checkIn: '2026-12-20', checkOut: '2026-12-22', voteEndsAt: 'x' });
});
