// Split that bill (worker/split) end to end: the balances the API returns are
// checked against the sums worked out here by hand, through adding, editing and
// deleting expenses, names typed in a different case, a burst of expenses
// landing at once (none may be lost), recording a payment to settle up, and
// the amount limits. Every expense it adds is removed at the end.
// Standalone use: TEST_BASE=http://localhost:8791 node tests/robustness/split.mjs
const B = process.env.TEST_BASE || 'http://localhost:8791';
const post = async (p, o) => (await fetch(B + p, { method: 'POST', body: JSON.stringify(o) })).json();
const get = async p => (await fetch(B + p)).json();
let pass = 0, fail = 0;
const ck = (n, c, x) => { if (c) pass++; else fail++; console.log(c ? 'OK  ' : 'FAIL', n, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); };

// names nobody else uses, so these balances come from this suite's expenses only
const tag = Date.now().toString(36).slice(-4);
const [A, Bo, C, D] = ['Ann', 'Bob', 'Cat', 'Dan'].map(n => 'Sp' + n + tag);
const mine = [A, Bo, C, D];
const ids = [];
const add = async o => { const r = await post('/api/expense', o); if (r.ok) ids.push(r.expense.id); return r; };
const bal = r => Object.fromEntries(mine.map(n => [n, r.balances[n] ?? null]));
const same = (r, want) => JSON.stringify(bal(r)) === JSON.stringify(Object.fromEntries(mine.map((n, i) => [n, want[i]])));
const sumAll = r => Object.values(r.balances).reduce((s, v) => s + v, 0);
// following the transfers leaves these four at zero
const settles = r => {
  const left = Object.fromEntries(mine.map(n => [n, r.balances[n] || 0]));
  for (const t of r.settlements) { if (t.from in left) left[t.from] += t.amountCents; if (t.to in left) left[t.to] -= t.amountCents; }
  return Object.values(left).every(v => v === 0);
};

// $90.00 by Ann for Ann, Bob, Cat: 30 each
let r = await add({ description: 'dinner', amountUSD: 90, paidBy: A, splitAmong: [A, Bo, C] });
ck('one expense: the payer is owed the others’ shares', r.ok && same(r, [6000, -3000, -3000, null]), bal(r));
// $100.00 by Bob for Ann, Bob, Cat: 33.34 + 33.33 + 33.33 — the odd cent goes to the first listed
r = await add({ description: 'gas', amountUSD: 100, paidBy: Bo, splitAmong: [A, Bo, C] });
ck('an amount that does not divide: shares still add up to the cent', r.ok && same(r, [6000 - 3334, -3000 + 10000 - 3333, -3000 - 3333, null]), bal(r));
// $19.99 by Dan for Ann only (paid for someone else, not himself)
r = await add({ description: 'ticket', amountUSD: 19.99, paidBy: D, splitAmong: [A] });
ck('paying for someone else: all of it is owed back', r.ok && same(r, [2666 - 1999, 3667, -6333, 1999]), bal(r));
ck('all balances sum to zero', sumAll(r) === 0, sumAll(r));
ck('the transfers settle everyone', settles(r), r.settlements);
// names in another case are the same people
r = await add({ description: 'coffee', amountUSD: 12, paidBy: A.toUpperCase(), splitAmong: [Bo.toLowerCase(), C, C.toUpperCase()] });
ck('a name typed in another case is the same person (and counted once)', r.ok && r.expense.paidBy === A && JSON.stringify(r.expense.splitAmong) === JSON.stringify([Bo, C])
  && same(r, [667 + 1200, 3667 - 600, -6333 - 600, 1999]) && Object.keys(r.balances).filter(n => n.toLowerCase().startsWith('sp') && n.endsWith(tag)).length === 4, bal(r));
const coffee = r.expense.id;

// editing: amount, payer and people all change, the balances follow
r = await post('/api/expense-update', { id: coffee, description: 'coffee', amountUSD: 20, paidBy: D, splitAmong: [A, Bo, C, D] });
ck('editing an expense recomputes from scratch', r.ok && same(r, [667 - 500, 3667 - 500, -6333 - 500, 1999 + 1500]), bal(r));
r = await post('/api/expense-update', { id: 'nope', amountUSD: 1, paidBy: A, splitAmong: [A] });
ck('editing an expense that is gone changes nothing', r.ok === false, r);
// deleting takes its effect away exactly
r = await post('/api/expense-remove', { id: coffee });
ids.splice(ids.indexOf(coffee), 1);
ck('deleting an expense takes it back out', r.ok && same(r, [667, 3667, -6333, 1999]), bal(r));

// a burst: 24 expenses at the same moment — every one must land, none twice
const before = (await get('/api/split')).expenses.length;
const burst = await Promise.all(Array.from({ length: 24 }, (_, i) => add({ description: 'burst ' + i, amountUSD: 1 + i, paidBy: mine[i % 4], splitAmong: mine })));
r = await get('/api/split');
const landed = r.expenses.filter(e => e.description.startsWith('burst ') && mine.includes(e.paidBy));
ck('24 expenses at once: all saved, none lost or doubled', burst.every(x => x.ok) && landed.length === 24 && r.expenses.length === before + 24 && new Set(landed.map(e => e.id)).size === 24, [landed.length, r.expenses.length - before]);
// worked out by hand: person k paid the sum of (1 + i) for i ≡ k mod 4, and owes a quarter of the 300 total
const want = [667, 3667, -6333, 1999].map((v, k) => v + [0, 1, 2, 3, 4, 5].reduce((s, j) => s + (1 + k + 4 * j) * 100, 0) - 7500);
ck('after the burst the balances are exactly the hand-worked sums', same(r, want), [bal(r), want]);
ck('still zero in total, and the transfers still settle everyone', sumAll(r) === 0 && settles(r), sumAll(r));
ck('at most three transfers among four people', r.settlements.filter(t => mine.includes(t.from) || mine.includes(t.to)).length <= 3, r.settlements);

// settling up by hand: each transfer recorded as a payment (paid by the sender, split only with the receiver)
for (const t of r.settlements.filter(x => mine.includes(x.from))) await add({ description: 'paid back', amountUSD: t.amountCents / 100, paidBy: t.from, splitAmong: [t.to] });
r = await get('/api/split');
ck('recording the transfers as payments leaves everyone at zero', same(r, [0, 0, 0, 0]) && !r.settlements.some(t => mine.includes(t.from) || mine.includes(t.to)), bal(r));

// amounts
r = await post('/api/expense', { description: 'huge', amountUSD: 1e12, paidBy: A, splitAmong: [A, Bo] });
ck('an absurd amount is refused', r.ok === false, r);
r = await post('/api/expense', { description: 'nobody', amountUSD: 5, paidBy: A, splitAmong: [] });
ck('an expense split among nobody is refused', r.ok === false, r);
r = await post('/api/expense', { description: 'no payer', amountUSD: 5, splitAmong: [A] });
ck('an expense with no payer is refused', r.ok === false, r);

for (const id of ids) await post('/api/expense-remove', { id });
r = await get('/api/split');
ck('cleaned up: none of these people are in the ledger any more', mine.every(n => !(n in r.balances)) && sumAll(r) === 0, bal(r));

console.log(`\nSPLIT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
