// Projects: the trips this site is used for. Shared by the worker and the page
// (like angel/questions.js), so a trip is described once.
//
// A project has its own members and its own data for every trip page (stays,
// flights, cars, schedule, tasks, dining, activities, gifts, expenses).
// Accounts, the Gameroom, the chat and quick polls are shared by everyone.
//
// legs: the stays of the trip, one shortlist each (worker/config/trips.js has
//   their storage keys and areas, web/src/lib/config.js how they are shown).
//   Leg keys are unique across projects: they are the first part of the URL
//   hash (#nov26/split), so a link also says which project it belongs to.
// editable: dates, the vote deadline and the head count (= members) are set in
//   the app (项目设置) and kept with the member list; checkIn / checkOut here are
//   only what it starts with. Without it they come from the config files.
// airport / tz: where people fly into, and the clock the schedule uses.
export const PROJECTS = {
  denver: { name: 'Denver 感恩节之旅', short: '感恩节 · Denver', tag: 'Thanksgiving 2026', emoji: '🦃', place: 'Colorado',
    legs: ['nov25', 'nov26'], airport: 'DEN', tz: 'America/Denver', tzName: '丹佛', center: [39.2, -105.3, 7] },
  dallas: { name: 'Dallas 圣诞团聚', short: '圣诞 · Dallas', tag: 'Christmas 2026', emoji: '🎄', place: 'Texas',
    legs: ['dallas'], airport: 'DFW', tz: 'America/Chicago', tzName: '达拉斯', center: [32.85, -96.95, 9],
    editable: true, checkIn: '2026-12-23', checkOut: '2026-12-27' },
};
// The project everything belonged to before there were projects: its data keeps
// the old storage keys, and a request that names no project means this one.
export const DEFAULT_PROJECT = 'denver';

// Is this one of the project keys? (An own key: '__proto__' and friends are not.)
export const isProject = p => typeof p === 'string' && Object.hasOwn(PROJECTS, p);

export const projectOfLeg = leg => Object.keys(PROJECTS).find(p => PROJECTS[p].legs.includes(leg)) || null;

const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(Date.parse(d + 'T00:00:00Z'));
export const nightsBetween = (checkIn, checkOut) => Math.round((Date.parse(checkOut + 'T00:00:00Z') - Date.parse(checkIn + 'T00:00:00Z')) / 86400000);
export const MAX_NIGHTS = 30;
// Check a pair of stay dates. Returns an error (Chinese, shown as is) or ''.
export function datesError(checkIn, checkOut) {
  if (!isDate(checkIn) || !isDate(checkOut)) return '日期格式不对';
  const n = nightsBetween(checkIn, checkOut);
  if (n < 1) return '离开要比到达晚至少一天';
  if (n > MAX_NIGHTS) return '最多 ' + MAX_NIGHTS + ' 晚';
  return '';
}
// '2026-12-24', '2026-12-27' -> '12月24–27'; across a month '12月30–1月2'.
export function dateLabel(checkIn, checkOut) {
  const [, m1, d1] = checkIn.split('-').map(Number), [, m2, d2] = checkOut.split('-').map(Number);
  return m1 + '月' + d1 + '–' + (m1 === m2 ? '' : m2 + '月') + d2;
}
