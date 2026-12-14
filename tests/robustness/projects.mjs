// Projects (worker/projects): two trips on one site, each with its own members
// and its own data. Checks who becomes a member and how (signing up inside a
// project, being added, doing something only someone on the trip would), that
// one project's expenses / tasks / cars / flights / gift draw never show in the
// other, taking someone off (their seat frees up, they leave the gift circle,
// refused while they are on an expense), and the dates set in the app.
// Standalone use: TEST_BASE=http://localhost:8791 node tests/robustness/projects.mjs
const B = process.env.TEST_BASE || 'http://localhost:8791';
const withP = (p, proj) => (proj === undefined ? p : p + (p.includes('?') ? '&' : '?') + 'p=' + proj);
const post = async (p, o, proj) => (await fetch(B + withP(p, proj), { method: 'POST', body: JSON.stringify(o) })).json();
const get = async (p, proj) => (await fetch(B + withP(p, proj))).json();
let pass = 0, fail = 0;
const ck = (n, c, x) => { if (c) pass++; else fail++; console.log(c ? 'OK  ' : 'FAIL', n, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); };

const tag = Date.now().toString(36).slice(-4);
const N = s => 'Pj' + s + tag;
const login = async (name, proj) => { const r = await post('/api/login', { name }, proj); return { name: r.user.name, token: r.user.token }; };
const members = async proj => (await get('/api/project', proj)).members;
const has = (list, n) => list.includes(n);

// ---- the list
let r = await get('/api/projects', '-');
const keys = (r.projects || []).map(p => p.project);
ck('both projects are listed', r.ok && keys.includes('denver') && keys.includes('dallas'), keys);
const dal0 = r.projects.find(p => p.project === 'dallas'), den0 = r.projects.find(p => p.project === 'denver');
ck('the first project spans its legs and is not set up in the app', den0.checkIn === '2026-11-25' && den0.checkOut === '2026-11-29' && !den0.editable, den0);
ck('the new project is set up in the app', dal0.editable === true && /^\d{4}-\d\d-\d\d$/.test(dal0.checkIn), dal0);

// ---- who becomes a member
const old = await login(N('Old'));            // a page from before projects: no p at all
const dal = await login(N('Dal'), 'dallas');  // signed up inside Dallas
const den = await login(N('Den'), 'denver');  // signed up inside Denver
const lost = await login(N('Lost'), '-');     // signed up on the picker
let [mDen, mDal] = [await members('denver'), await members('dallas')];
ck('an account made with no project joins the first one only', has(mDen, old.name) && !has(mDal, old.name));
ck('an account made inside a project joins that one only', has(mDal, dal.name) && !has(mDen, dal.name) && has(mDen, den.name) && !has(mDal, den.name));
ck('an account made on the picker joins nothing', !has(mDen, lost.name) && !has(mDal, lost.name));
await login(dal.name, 'denver');
ck('signing in again elsewhere does not join', !has(await members('denver'), dal.name));

// ---- adding and taking off
r = await post('/api/project/members', { add: [den.name] }, 'dallas');
ck('changing members needs a sign-in', r.ok === false && /登录/.test(r.error), r);
r = await post('/api/project/members', { ...dal, add: [den.name, N('Guest')] }, 'dallas');
ck('adding an account and a brand-new name', r.ok && has(r.members, den.name) && has(r.members, N('Guest')) && (r.users || []).some(u => u.name === N('Guest')), r.members);
ck('the change is logged with who made it', r.log[0].by === dal.name && r.log[0].what.includes(den.name), r.log[0]);
ck('the new name got an account but is not in the other project', !has(await members('denver'), N('Guest')));
r = await post('/api/project/members', { ...lost, add: [lost.name] }, 'dallas');
ck('joining yourself', r.ok && has(r.members, lost.name) && r.log[0].what === '加入了', r.log && r.log[0]);
r = await post('/api/project/members', { ...dal, add: [den.name.toLowerCase()] }, 'dallas');
ck('adding someone twice (other case) keeps one entry', r.members.filter(m => m.toLowerCase() === den.name.toLowerCase()).length === 1, r.members);

// ---- data stays apart
const ids = [];
r = await post('/api/expense', { description: 'tree', amountUSD: 60, paidBy: dal.name, splitAmong: [dal.name, den.name, N('Guest')] }, 'dallas');
if (r.ok) ids.push(r.expense.id);
ck('an expense in Dallas', r.ok && r.balances[dal.name] === 4000 && r.balances[den.name] === -2000, r.balances && r.balances[dal.name]);
const [sDen, sDal] = [await get('/api/split', 'denver'), await get('/api/split', 'dallas')];
ck('is in Dallas’ ledger and not in Denver’s', sDal.expenses.some(e => e.id === ids[0]) && !sDen.expenses.some(e => e.id === ids[0]) && !(dal.name in sDen.balances));
ck('no project asked = the first one (older pages)', JSON.stringify((await get('/api/split')).expenses.map(e => e.id)) === JSON.stringify(sDen.expenses.map(e => e.id)));
r = await post('/api/expense', { description: 'cab', amountUSD: 10, paidBy: N('Walk'), splitAmong: [dal.name] }, 'dallas');
if (r.ok) ids.push(r.expense.id);
ck('a new name on an expense becomes a member of that project only', r.ok && has(await members('dallas'), N('Walk')) && !has(await members('denver'), N('Walk')));

r = await post('/api/todos', { ...dal, title: 'buy lights ' + tag, phase: 'pre', assignees: [den.name, old.name] }, 'dallas');
const todo = (r.items || []).find(t => t.title === 'buy lights ' + tag);
ck('a task in Dallas: only members can be put on it', r.ok && todo && todo.assignees.includes(den.name) && !todo.assignees.includes(old.name), todo);
ck('and it is not on Denver’s list', !(await get('/api/todos', 'denver')).items.some(t => t.title === 'buy lights ' + tag));

const [aDen, aDal] = [await get('/api/activities', 'denver'), await get('/api/activities', 'dallas')];
ck('Denver keeps its seeded activities, Dallas starts empty', aDen.activities.length >= 10 && aDal.activities.length === 0, [aDen.activities.length, aDal.activities.length]);
const [cDen, cDal] = [await get('/api/cars', 'denver'), await get('/api/cars', 'dallas')];
ck('Dallas has its own cars and lists its own people', cDal.cars.length >= 1 && has(cDal.people, dal.name) && !has(cDal.people, old.name) && has(cDen.people, old.name), cDal.people);
const fDal = await get('/api/flights', 'dallas');
ck('flights list the project’s members', fDal.people.some(p => p.name === dal.name) && !fDal.people.some(p => p.name === old.name));
r = await get('/api/state?trip=dallas', 'dallas');
ck('the Dallas shortlist exists, with the Dallas ledger', Array.isArray(r.listings) && r.vote && r.vote.open === true && r.expenses.some(e => e.id === ids[0]), r.vote);
ck('Denver’s shortlists are untouched', (await get('/api/state?trip=nov26', 'denver')).listings.length > 0);

// ---- doing something on the trip joins you
const drv = await login(N('Drv'), '-');
r = await post('/api/cars/seat', { ...drv, car: cDal.cars[0].id, seat: 'driver' }, 'dallas');
ck('taking a seat joins the project', r.ok && r.cars[0].seats.driver === drv.name && has(r.people, drv.name) && has(await members('dallas'), drv.name), r.error);
const fly = await login(N('Fly'), '-');
r = await post('/api/flights', { ...fly, noFlight: true }, 'dallas');
ck('saving your flights joins the project', r.ok && r.people.some(p => p.name === fly.name && p.noFlight), r.error);
ck('none of that touched Denver', !has(await members('denver'), drv.name) && !has(await members('denver'), fly.name));

// ---- the gift draw is among the project's members
r = await post('/api/angel/draw', { ...dal }, 'dallas');
const pool = (await members('dallas')).length;
ck('the draw takes every member of the project', r.ok && r.drawn && r.people.length === pool && r.people.every(p => p.inDraw) && !r.people.some(p => p.name === old.name), [r.error, pool]);
r = await get('/api/angel?name=' + encodeURIComponent(old.name) + '&token=' + old.token, 'denver');
ck('and Denver’s draw is its own', r.ok && !r.people.some(p => p.name === dal.name));

// ---- taking someone off
r = await post('/api/project/members', { ...dal, remove: [den.name] }, 'dallas');
ck('someone on an expense cannot be taken off', r.ok === false && /分账/.test(r.error) && has(r.members, den.name), r.error);
r = await post('/api/project/members', { ...dal, remove: [drv.name] }, 'dallas');
ck('taking someone off', r.ok && !has(r.members, drv.name) && r.log[0].what.includes('移出'), r.log && r.log[0]);
r = await get('/api/cars', 'dallas');
ck('frees their seat and drops them from the page', r.cars[0].seats.driver === null && !has(r.people, drv.name), r.cars[0].seats);
r = await get('/api/angel?name=' + encodeURIComponent(dal.name) + '&token=' + dal.token, 'dallas');
ck('and takes them out of the gift circle, which stays whole', r.ok && r.drawn && !r.people.some(p => p.name === drv.name) && r.people.every(p => p.inDraw) && r.master, r.people && r.people.length);
r = await post('/api/project/members', { ...fly, remove: [fly.name] }, 'dallas');
ck('leaving yourself', r.ok && !has(r.members, fly.name) && r.log[0].what === '退出了', r.log && r.log[0]);

// ---- dates set in the app
r = await post('/api/project/settings', { ...dal, checkIn: '2026-12-23', checkOut: '2026-12-28', voteEndsAt: '' }, 'dallas');
ck('setting the dates', r.ok && r.checkIn === '2026-12-23' && r.checkOut === '2026-12-28' && r.voteEndsAt === null && /日期/.test(r.log[0].what), r);
ck('the picker shows them', (await get('/api/projects', '-')).projects.find(p => p.project === 'dallas').checkOut === '2026-12-28');
r = await post('/api/project/settings', { ...dal, checkIn: '2026-12-28', checkOut: '2026-12-23' }, 'dallas');
ck('dates the wrong way round are refused', r.ok === false && !!r.error, r);
r = await post('/api/project/settings', { ...dal, checkIn: 'soon', checkOut: '2026-12-23' }, 'dallas');
ck('a date that is not a date is refused', r.ok === false, r);
r = await post('/api/project/settings', { checkIn: '2026-12-24', checkOut: '2026-12-27' }, 'dallas');
ck('setting dates needs a sign-in', r.ok === false && /登录/.test(r.error), r);
r = await post('/api/project/settings', { ...old, checkIn: '2026-11-20', checkOut: '2026-11-22' }, 'denver');
ck('the first project’s dates cannot be changed here', r.ok === false && (await get('/api/project', 'denver')).checkIn === '2026-11-25', r);
// a deadline in the past closes the Dallas vote; clearing it opens it again
r = await post('/api/project/settings', { ...dal, checkIn: '2026-12-23', checkOut: '2026-12-28', voteEndsAt: '2026-01-01T00:00:00Z' }, 'dallas');
ck('a vote deadline is kept', r.ok && r.voteEndsAt === '2026-01-01T00:00:00.000Z', r.voteEndsAt);
r = await get('/api/state?trip=dallas', 'dallas');
ck('and closes the Dallas vote once it has passed', r.vote.open === false && r.vote.voteEndsAt === '2026-01-01T00:00:00.000Z', r.vote);
r = await post('/api/project/settings', { ...dal, checkIn: '2026-12-23', checkOut: '2026-12-27', voteEndsAt: '' }, 'dallas');
ck('clearing it opens the vote again', r.ok && (await get('/api/state?trip=dallas', 'dallas')).vote.open === true);

// ---- clean up what this suite put in the ledgers and lists
for (const id of ids) await post('/api/expense-remove', { id }, 'dallas');
if (todo) await post('/api/todos/delete', { ...dal, id: todo.id }, 'dallas');
ck('cleaned up', !(await get('/api/split', 'dallas')).expenses.some(e => ids.includes(e.id)));

console.log(`\nprojects: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
