// Pure ledger math for Split that bill: no storage, easy to test.
// Money is handled in integer cents to avoid float drift. Each expense is
// split equally among splitAmong; leftover cents go one each to the first
// participants (in listed order) so shares always sum to the exact total.
export function computeBalances(expenses) {
  const bal = {};
  for (const e of expenses || []) {
    const cents = Math.round(Number(e.amountCents) || 0);
    const among = (e.splitAmong || []).filter(Boolean);
    if (!cents || !among.length || !e.paidBy) continue;
    bal[e.paidBy] = (bal[e.paidBy] || 0) + cents;
    const base = Math.floor(cents / among.length);
    let rem = cents - base * among.length;
    for (const name of among) {
      const share = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      bal[name] = (bal[name] || 0) - share;
    }
  }
  return bal;
}

// Settle-up with the fewest transfers that clear every balance.
//
// n people with a non-zero balance can always settle in n - 1 transfers. To
// do better, the people have to fall into groups that each sum to zero on
// their own: a group of g settles inside itself in g - 1, so k such groups
// need n - k transfers in all, and no plan can beat the largest k. Finding
// that k is a search over subsets (there is no shortcut: it is a subset-sum
// problem), which is instant for a group of friends — EXACT_MAX people is
// 2^16 subsets. Past that, the rest are settled as one group: still correct,
// at most n - 1 transfers, just not proven fewest.
//
// A pair whose balances cancel exactly (-$30 and +$30) is always one of the
// groups in some best plan, so those are paired off before the search.
export const EXACT_MAX = 16;

// One group that sums to zero: the biggest debtor pays the biggest creditor
// until both sides are out. At most (people - 1) transfers.
function settleGroup(people, out) {
  const debtors = people.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]);
  const creditors = people.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  let di = 0, ci = 0;
  let dLeft = debtors.length ? -debtors[0][1] : 0;
  let cLeft = creditors.length ? creditors[0][1] : 0;
  while (di < debtors.length && ci < creditors.length) {
    const amt = Math.min(dLeft, cLeft);
    if (amt > 0) out.push({ from: debtors[di][0], to: creditors[ci][0], amountCents: amt });
    dLeft -= amt; cLeft -= amt;
    if (dLeft === 0) { di++; if (di < debtors.length) dLeft = -debtors[di][1]; }
    if (cLeft === 0) { ci++; if (ci < creditors.length) cLeft = creditors[ci][1]; }
  }
}

// Cut people (non-zero balances summing to zero, at most EXACT_MAX of them)
// into as many zero-sum groups as possible. best[m] is the most zero-sum
// sets in a chain m ⊃ … ⊃ ∅ made by dropping one person at a time; the
// steps between the zero-sum sets of the best chain are the groups.
function zeroSumGroups(people) {
  const n = people.length, size = 1 << n;
  const sum = new Float64Array(size), best = new Uint8Array(size), drop = new Uint8Array(size);
  for (let m = 1; m < size; m++) {
    const low = m & -m;
    sum[m] = sum[m ^ low] + people[31 - Math.clz32(low)][1];
    let b = -1, bit = 0;
    for (let rest = m; rest; rest &= rest - 1) {
      const x = rest & -rest;
      if (best[m ^ x] > b) { b = best[m ^ x]; bit = x; }
    }
    best[m] = b + (sum[m] === 0 ? 1 : 0);
    drop[m] = 31 - Math.clz32(bit);
  }
  const groups = [];
  for (let m = size - 1, top = m; m;) {
    m ^= 1 << drop[m];
    if (sum[m] === 0) { groups.push(people.filter((_, i) => (top ^ m) >> i & 1)); top = m; }
  }
  return groups;
}

export function computeSettlements(balances) {
  let people = Object.entries(balances || {}).map(([n, v]) => [n, Math.round(Number(v) || 0)]).filter(([, v]) => v);
  // balances made from expenses always sum to zero; anything else can't be settled exactly
  const out = [];
  if (people.reduce((s, [, v]) => s + v, 0) !== 0) { settleGroup(people, out); return out; }
  const people0 = people;
  // exact pairs first, biggest first
  people.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const used = new Set();
  for (const [i, a] of people.entries()) {
    if (used.has(i) || a[1] > 0) continue;
    const k = people.findIndex((b, x) => !used.has(x) && b[1] === -a[1]);
    if (k < 0) continue;
    used.add(i); used.add(k);
    settleGroup([a, people[k]], out);
  }
  people = people.filter((_, i) => !used.has(i));
  const groups = people.length && people.length <= EXACT_MAX ? zeroSumGroups(people) : [people];
  for (const g of groups) settleGroup(g, out);
  // whoever owes the most first, each person's transfers together, biggest first
  const owes = Object.fromEntries(people0);
  return out.sort((a, b) => owes[a.from] - owes[b.from] || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || b.amountCents - a.amountCents);
}

export function splitView(split) {
  const balances = computeBalances(split.expenses);
  return { expenses: split.expenses, balances, settlements: computeSettlements(balances) };
}
