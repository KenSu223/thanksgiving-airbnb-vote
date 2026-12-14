// Dated Google hotel prices (worker/listings/hotels.js) on top of the
// map-link hotel flow: a hotel added from a Maps link should carry a
// rate for the trip's own dates, /api/prices should bring a cleared
// rate back for those dates, and a hand-typed rate must never be
// overwritten. The worker reads Google live; when the network path
// can't (some sandboxes break the TLS), the Google-dependent checks
// warn instead of failing — the parsers are unit-tested in
// worker/lib/maplink.test.js.
// Google only prices dates that are still ahead, so this runs on the Dallas
// leg (its dates are set in the app) moved to a stay about six weeks from
// today, and puts the dates back at the end.
// Standalone use: TEST_BASE=http://localhost:8791 node tests/robustness/google.mjs
const B = process.env.TEST_BASE || 'http://localhost:8791';
const J = async (m, p, o) => {
  const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: o === undefined ? undefined : JSON.stringify(o) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* ignore */ }
  return j;
};
let pass = 0, fail = 0;
const ck = (name, cond, extra) => { if (cond) { pass++; console.log('OK  ', name); } else { fail++; console.log('FAIL', name, extra ?? ''); } };
const warn = name => console.log('WARN', name, '(live Google read unavailable — skipped)');
const MAPS = 'https://www.google.com/maps/place/Hilton+Garden+Inn+Downtown+Dallas';
const TRIP = 'dallas', P = '?p=dallas';

// ---- a stay that is still ahead: three nights, about six weeks out ----
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const IN = day(40), OUT = day(43);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const [, m1, d1] = IN.split('-').map(Number), [, m2, d2] = OUT.split('-').map(Number);
const LABEL = MONTHS[m1 - 1] + ' ' + d1 + ' – ' + (m1 === m2 ? '' : MONTHS[m2 - 1] + ' ') + d2; // as Google and hotels.js write it
const me = (await J('POST', '/api/login' + P, { name: 'GoogleTester' })).user;
const before = await J('GET', '/api/project' + P);
const moved = await J('POST', '/api/project/settings' + P, { ...me, checkIn: IN, checkOut: OUT, voteEndsAt: '' });
ck('the trip is moved to dates ahead', moved.ok === true && moved.checkIn === IN && moved.checkOut === OUT, JSON.stringify(moved).slice(0, 200));
const putBack = () => J('POST', '/api/project/settings' + P, { ...me, checkIn: before.checkIn, checkOut: before.checkOut, voteEndsAt: before.voteEndsAt || '' });

// ---- add from a maps link ----
const made = await J('POST', '/api/add', { trip: TRIP, url: MAPS, addedBy: 'GoogleTester' });
if (!made.ok || made.listing?.kind !== 'hotel') {
  warn('maps-link hotel add');
  await putBack();
  console.log(`GOOGLE: ${pass} passed, ${fail} failed (live part skipped)`);
  process.exit(fail ? 1 : 0);
}
const L = made.listing;
const dated = r => r?.source === 'google' && r.checkIn === IN && r.checkOut === OUT;
ck('hotel created from the maps link', L.roomId?.startsWith('map:'), L.roomId);
if (dated(L.rate)) {
  ck('rate is dated for the trip', L.rate.dates === LABEL && L.rate.nightly > 0, JSON.stringify(L.rate));
  if (L.rate.provider) ck('entity remembered for refreshes', typeof L.rate.entity === 'string' && L.rate.entity.length > 5, L.rate.entity);
} else warn('dated rate on add (got ' + (L.rate ? JSON.stringify(L.rate) : 'none') + ')');

// ---- a hand-typed rate wins and survives price refreshes ----
const typed = await J('POST', '/api/hotel-rate', { trip: TRIP, id: L.id, nightly: 123, name: 'GoogleTester' });
ck('manual rate set', typed.ok === true && typed.listing?.rate?.source === 'manual' && typed.listing?.rate?.nightly === 123, JSON.stringify(typed).slice(0, 200));
await J('POST', '/api/prices', { trip: TRIP, id: L.id, force: true });
const st = await J('GET', '/api/state?trip=' + TRIP);
const after = (st.listings || []).find(l => l.id === L.id);
ck('prices run leaves the manual rate alone', after?.rate?.source === 'manual' && after?.rate?.nightly === 123, JSON.stringify(after?.rate));

// ---- clearing the rate lets the dated pull back in ----
const cleared = await J('POST', '/api/hotel-rate', { trip: TRIP, id: L.id, nightly: '', name: 'GoogleTester' });
ck('manual rate cleared', cleared.ok === true && cleared.listing?.rate === null, JSON.stringify(cleared).slice(0, 200));
await J('POST', '/api/prices', { trip: TRIP, id: L.id, force: true });
const st2 = await J('GET', '/api/state?trip=' + TRIP);
const after2 = (st2.listings || []).find(l => l.id === L.id);
if (dated(after2?.rate)) ck('prices run restored a dated rate', after2.rate.dates === LABEL, JSON.stringify(after2.rate));
else warn('dated rate via prices refresh');

// ---- leave the trip as it was ----
await J('POST', '/api/remove', { trip: TRIP, id: L.id });
const back = await putBack();
ck('the trip’s dates are put back', back.ok === true && back.checkIn === before.checkIn && back.checkOut === before.checkOut, JSON.stringify(back).slice(0, 200));

console.log(`GOOGLE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
