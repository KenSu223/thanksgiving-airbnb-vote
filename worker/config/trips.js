import { SEED } from './seed.js';
import { PROJECTS, DEFAULT_PROJECT, isProject, projectOfLeg } from '../../web/src/lib/projects.js';

export { PROJECTS, DEFAULT_PROJECT, isProject };

// ---- Trips: each leg has its own shortlist under its own KV key ----
// A leg belongs to a project (web/src/lib/projects.js — a project is a whole
// trip, with its own members and data; Denver has two legs, Dallas one).
// nov26 keeps the original 'state:v1' key so the existing list carries over.
// voteEndsAt: when voting closes (12:00 AM Pacific time on that date, as UTC).
//   After it, votes/adds/removes are refused and the group's pick is shown.
// booked: the listing the group actually booked (set by hand). It is the pick
//   whatever the votes say, and even though Airbnb now shows its dates as taken.
//   null: voting stays open, no deadline.
// zones: the trip's named areas, each a center and a radius in km. A new
// listing inside one gets that area (see listings/zones.js). Names must match
// `areas` in web/src/lib/config.js, which sets their tab order.
// The dallas leg's dates, deadline and head count are set in the app: what is
// here is only what it starts with (projects/store.js tripFor reads the rest).
export const TRIPS = {
  nov25: { kvKey: 'state:nov25:v1', seed: [], checkIn: '2026-11-25', checkOut: '2026-11-26', people: 9,
    voteEndsAt: '2026-10-15T07:00:00Z', // 10/15 00:00 PDT
    zones: [
      { name: 'Denver 市区', lat: 39.7392, lng: -104.9903, km: 10 },
      { name: 'Denver 周边', lat: 39.7392, lng: -104.9903, km: 50 },
    ], },
  nov26: { kvKey: 'state:v1', seed: SEED, checkIn: '2026-11-26', checkOut: '2026-11-29', people: 14,
    voteEndsAt: '2026-10-31T07:00:00Z', // 10/31 00:00 PDT (first closed 10/18, reopened 10/30, booked 10/31)
    booked: 'mvvpbyctfk7lj0', // Spacious Retreat for 16+ w/ Waterfall and Hot Tub
    zones: [
      { name: '大沙丘区域', lat: 37.7326, lng: -105.5122, km: 60 },
      { name: '落基山 · Estes Park', lat: 40.3772, lng: -105.5217, km: 30 },
    ], },
  dallas: { kvKey: 'state:dallas:v1', seed: [], checkIn: PROJECTS.dallas.checkIn, checkOut: PROJECTS.dallas.checkOut, people: 2,
    voteEndsAt: null,
    zones: [
      { name: 'Dallas 市区', lat: 32.7767, lng: -96.7970, km: 15 },
      { name: 'Fort Worth', lat: 32.7555, lng: -97.3308, km: 15 },
      { name: 'DFW 周边', lat: 32.8998, lng: -97.0403, km: 80 },
    ], },
};
for (const k of Object.keys(TRIPS)) { TRIPS[k].key = k; TRIPS[k].project = projectOfLeg(k); }

export const DEFAULT_TRIP = 'nov26'; // requests without a trip (old cached pages) hit the original list
// Tests only: VOTE_OPEN (trip keys, comma-separated; the robustness suite sets
// "nov26") keeps those trips' voting open whatever the date, so the vote tests
// don't start failing once a real deadline passes. The deployed worker never sets it.
export const voteForcedOpen = (key, env) => String(env?.VOTE_OPEN || '').split(',').map(s => s.trim()).includes(key);
// The leg as the config has it. Handlers that need its dates, deadline or head
// count use tripFor (projects/store.js), which adds what was set in the app.
export const tripOf = (t, env) => {
  const key = typeof t === 'string' && Object.hasOwn(TRIPS, t) ? t : DEFAULT_TRIP;
  return voteForcedOpen(key, env) ? { ...TRIPS[key], voteEndsAt: null } : TRIPS[key];
};

// Which project a request is for: ?p=… (the page adds it to every call,
// web/src/lib/api.js). A request without one is an older page: the first project.
export const projectOf = url => {
  const p = url && url.searchParams ? url.searchParams.get('p') : url;
  return isProject(p) ? p : DEFAULT_PROJECT;
};
// Where a project keeps one of its documents. The first project keeps the keys
// everything had before there were projects ('split:v1'); the others get their
// own ('split:dallas:v1').
export const docKey = (base, project) => (project !== DEFAULT_PROJECT && isProject(project) ? base + ':' + project + ':v1' : base + ':v1');
export const PROJECT_KEYS = Object.keys(PROJECTS);
