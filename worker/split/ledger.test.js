// node --test worker/split/ledger.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBalances, computeSettlements, splitView, EXACT_MAX } from './ledger.js';

// a seeded rand, so a failure can be run again
const rng = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

// After the transfers, everyone is at zero; nobody pays who is owed, nobody is paid who owes.
function assertSettles(balances, transfers) {
  const left = { ...balances };
  for (const t of transfers) {
    assert.ok(Number.isInteger(t.amountCents) && t.amountCents > 0, 'a transfer is a positive number of cents');
    assert.ok(balances[t.from] < 0, t.from + ' owes, so pays');
    assert.ok(balances[t.to] > 0, t.to + ' is owed, so is paid');
    left[t.from] += t.amountCents; left[t.to] -= t.amountCents;
  }
  for (const [n, v] of Object.entries(left)) assert.equal(v, 0, n + ' is settled');
}

// The fewest transfers, the slow obvious way: try every way of cutting the
// people into groups, count the groups that sum to zero.
function fewest(balances) {
  const vals = Object.values(balances).filter(Boolean);
  let bestGroups = 0;
  const sums = [];
  (function place(i) {
    if (i === vals.length) { if (sums.every(s => s === 0)) bestGroups = Math.max(bestGroups, sums.length); return; }
    for (let g = 0; g < sums.length; g++) { sums[g] += vals[i]; place(i + 1); sums[g] -= vals[i]; }
    sums.push(vals[i]); place(i + 1); sums.pop();
  })(0);
  return vals.length - bestGroups;
}

test('balances: the payer is owed what the others owe; shares add up to the cent', () => {
  const bal = computeBalances([
    { paidBy: 'A', amountCents: 9000, splitAmong: ['A', 'B', 'C'] },
    { paidBy: 'B', amountCents: 1000, splitAmong: ['A', 'C'] }, // paid for others only
    { paidBy: 'C', amountCents: 100, splitAmong: ['A', 'B', 'C'] }, // 34 + 33 + 33
  ]);
  assert.deepEqual(bal, { A: 9000 - 3000 - 500 - 34, B: -3000 + 1000 - 33, C: -3000 - 500 + 100 - 33 });
  assert.equal(Object.values(bal).reduce((s, v) => s + v, 0), 0);
  // nothing to split, nobody to split it, nobody paid: skipped
  assert.deepEqual(computeBalances([{ paidBy: 'A', amountCents: 0, splitAmong: ['B'] }, { paidBy: 'A', amountCents: 5, splitAmong: [] }, { amountCents: 5, splitAmong: ['B'] }]), {});
  assert.deepEqual(computeBalances(null), {});
});

test('balances always sum to zero, whatever the amounts', () => {
  const rand = rng(7), names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  for (let round = 0; round < 200; round++) {
    const expenses = Array.from({ length: 1 + Math.floor(rand() * 12) }, () => ({
      paidBy: names[Math.floor(rand() * names.length)],
      amountCents: 1 + Math.floor(rand() * 50000),
      splitAmong: names.filter(() => rand() < 0.6),
    }));
    const { balances, settlements } = splitView({ expenses });
    assert.equal(Object.values(balances).reduce((s, v) => s + v, 0), 0);
    assertSettles(balances, settlements);
  }
});

test('recording a payment (paid by the one who owed, split only with the one owed) settles it', () => {
  const expenses = [{ paidBy: 'A', amountCents: 9000, splitAmong: ['A', 'B', 'C'] }];
  assert.deepEqual(computeBalances(expenses), { A: 6000, B: -3000, C: -3000 });
  expenses.push({ paidBy: 'B', amountCents: 3000, splitAmong: ['A'] }); // B pays A back
  assert.deepEqual(computeBalances(expenses), { A: 3000, B: 0, C: -3000 });
  assert.deepEqual(computeSettlements(computeBalances(expenses)), [{ from: 'C', to: 'A', amountCents: 3000 }]);
  expenses.push({ paidBy: 'C', amountCents: 3000, splitAmong: ['A'] });
  assert.deepEqual(computeBalances(expenses), { A: 0, B: 0, C: 0 });
  assert.deepEqual(computeSettlements(computeBalances(expenses)), []);
});

test('one person paid for everyone: each of the others pays them once', () => {
  const bal = computeBalances([{ paidBy: 'A', amountCents: 500, splitAmong: ['A', 'B', 'C', 'D'] }]);
  const s = computeSettlements(bal);
  assert.deepEqual(s.map(t => t.to), ['A', 'A', 'A']);
  assert.deepEqual(s.map(t => t.amountCents), [125, 125, 125]);
  assertSettles(bal, s);
  assert.deepEqual(computeSettlements({}), []);
  assert.deepEqual(computeSettlements({ A: 0, B: 0 }), []);
});

test('fewest transfers where biggest-pays-biggest takes one too many', () => {
  // biggest-first would go 8→7, 8→5, 5→5, 5→1 (4); pairing the two 5s leaves 8→7, 8→1 (3)
  const bal = { D1: -800, D2: -500, C1: 700, C2: 500, C3: 100 };
  const s = computeSettlements(bal);
  assertSettles(bal, s);
  assert.equal(s.length, 3);
  assert.ok(s.some(t => t.from === 'D2' && t.to === 'C2' && t.amountCents === 500));
  // two separate trios hidden in six people: 4 transfers, not 5
  const two = { a: -700, b: -200, c: 900, d: -600, e: -500, f: 1100 };
  assertSettles(two, computeSettlements(two));
  assert.equal(computeSettlements(two).length, 4);
});

test('it is the fewest: checked against every way of grouping, on random ledgers', () => {
  const rand = rng(42);
  for (let round = 0; round < 400; round++) {
    const n = 2 + Math.floor(rand() * 8); // up to 9 people
    const bal = {};
    let total = 0;
    for (let i = 0; i < n - 1; i++) { const v = Math.floor(rand() * 21) - 10; bal['P' + i] = v * 100; total += v * 100; }
    bal['P' + (n - 1)] = 0 - total;
    const s = computeSettlements(bal);
    assertSettles(bal, s);
    assert.equal(s.length, fewest(bal), JSON.stringify(bal));
  }
});

test('a full house of sixteen is still exact, and a bigger crowd still settles', () => {
  // eight pairs that cancel only across the sort order: 16 people, 8 transfers
  const bal = {};
  for (let i = 0; i < 8; i++) { bal['d' + i] = -(1000 + i * 37); bal['c' + i] = 1000 + i * 37; }
  assert.equal(computeSettlements(bal).length, 8);
  // sixteen with no pair to take first: three groups (5 + 5 + 6), so 13 transfers
  const hard = { a1: -1100, a2: -1300, a3: -1700, a4: 1900, a5: 2200, b1: -2300, b2: -2900, b3: 3100, b4: 3700, b5: -1600,
    c1: -4100, c2: -4300, c3: 4700, c4: 5200, c5: -5900, c6: 4400 };
  assert.equal(Object.values(hard).reduce((s, v) => s + v, 0), 0);
  const t0 = Date.now();
  const s = computeSettlements(hard);
  assertSettles(hard, s);
  assert.ok(s.length <= 13, s.length + ' transfers');
  assert.ok(Date.now() - t0 < 500, 'quick enough to run on every request');
  // more people than the exact search takes: still settles, in at most n - 1
  const rand = rng(3), crowd = {};
  let total = 0;
  for (let i = 0; i < EXACT_MAX + 8; i++) { const v = 1 + Math.floor(rand() * 9000) + i * 10007; crowd['x' + i] = i % 2 ? v : -v; total += crowd['x' + i]; }
  crowd.last = 0 - total;
  const big = computeSettlements(crowd);
  assertSettles(crowd, big);
  assert.ok(big.length <= Object.keys(crowd).length - 1);
});
