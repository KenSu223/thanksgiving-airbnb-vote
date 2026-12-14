// A project's own record: who is in it, and (for a project whose dates are set
// in the app) its dates and vote deadline. Kept in the store (worker/store)
// under project:v1 for the first project and project:<key>:v1 for the others:
//   { members: [account name], checkIn?, checkOut?, voteEndsAt?, log: [{ at, by, what }] }
//
// Members are accounts from the one shared user list (users/users.js): being a
// member is what puts someone on a project's people lists — who splits the
// bills, who is in the gift draw, whose flights and seats show. The first
// project starts with everyone who had an account when projects arrived; a new
// project starts empty. After that people are added by hand (the 成员 dialog),
// by making their account from inside the project, or by doing something there
// that only someone on the trip would (taking a car seat, saving a flight,
// answering the gift questions, being put on an expense).
import { readDoc, transact } from '../lib/store.js';
import { PROJECTS, DEFAULT_PROJECT, TRIPS, docKey, tripOf, voteForcedOpen } from '../config/trips.js';
import { getUsers, nameKey } from '../users/users.js';

const LOG_KEEP = 30;
const keyOf = project => docKey('project', project);

const normalize = d => {
  if (!d || typeof d !== 'object') d = {};
  if (!Array.isArray(d.members)) d.members = [];
  if (!Array.isArray(d.log)) d.log = [];
  return d;
};
// The record a project starts with.
async function firstRecord(env, project) {
  const members = project === DEFAULT_PROJECT ? (await getUsers(env)).map(u => u.name) : [];
  return { members, log: [], updatedAt: Date.now() };
}

export async function getProject(env, project) {
  const { doc } = await readDoc(env, keyOf(project));
  if (doc) return normalize(doc);
  // First read: write the starting record once, through the versioned path
  // (two first reads racing end up with the same one).
  return transact(env, keyOf(project), async current => {
    if (current) return { result: normalize(current) };
    const first = await firstRecord(env, project);
    return { doc: first, result: first };
  });
}

// fn(record) mutates the freshest record and returns the caller's result
// ({ error } leaves it unwritten); the commit is version-checked (lib/store.js).
export async function updateProject(env, project, fn) {
  return transact(env, keyOf(project), async current => {
    const d = current ? normalize(current) : await firstRecord(env, project);
    const result = await fn(d);
    if (result && result.error) return current ? { result } : { doc: d, result };
    d.updatedAt = Date.now();
    return { doc: d, result };
  });
}

export function note(d, by, what) {
  d.log.push({ at: Date.now(), by, what });
  if (d.log.length > LOG_KEEP) d.log.splice(0, d.log.length - LOG_KEEP);
}

// The accounts that are members, in the user list's order. A name on the
// record whose account is gone (retired) simply isn't one.
export const membersOf = (users, record) => {
  const set = new Set(record.members.map(nameKey));
  return users.filter(u => set.has(nameKey(u.name)));
};
export const isMember = (record, name) => record.members.some(m => nameKey(m) === nameKey(name));

// Everything a people list needs: all accounts (to check who is calling and to
// spell names), the project's members, and its record.
export async function getRoster(env, project) {
  const [users, record] = await Promise.all([getUsers(env), getProject(env, project)]);
  return { users, members: membersOf(users, record), record };
}

// Put these accounts (their names as the user list spells them) on the project.
// Nothing is written when they are all in already. by: who did it, for the log
// (left out when someone joins by using the project).
export async function addMembers(env, project, names, by) {
  const wanted = [...new Set((names || []).filter(Boolean))];
  const record = await getProject(env, project);
  if (wanted.every(n => isMember(record, n))) return record;
  return updateProject(env, project, d => {
    const added = wanted.filter(n => !isMember(d, n));
    d.members.push(...added);
    if (added.length && by) note(d, by, '加了 ' + added.join('、'));
    return d;
  });
}

// What a project's dates and deadline are right now.
export function settingsOf(project, record) {
  const P = PROJECTS[project];
  if (P.editable) return { checkIn: record.checkIn || P.checkIn, checkOut: record.checkOut || P.checkOut, voteEndsAt: record.voteEndsAt || null };
  const legs = P.legs.map(k => TRIPS[k]);
  return { checkIn: legs.map(l => l.checkIn).sort()[0], checkOut: legs.map(l => l.checkOut).sort().pop(), voteEndsAt: null };
}

// A leg with the dates, deadline and head count it has today. For a project
// set up in the config that is the config; for one set up in the app, its
// record's dates and deadline, and as many people as it has members.
export async function tripFor(env, t) {
  const trip = tripOf(t, env);
  if (!PROJECTS[trip.project].editable) return trip;
  const { members, record } = await getRoster(env, trip.project);
  const s = settingsOf(trip.project, record);
  return { ...trip, checkIn: s.checkIn, checkOut: s.checkOut, people: members.length || trip.people,
    voteEndsAt: voteForcedOpen(trip.key, env) ? null : s.voteEndsAt };
}

// A retired account (users/retire.js) comes off every project.
export async function scrubUserFromProjects(env, user) {
  for (const project of Object.keys(PROJECTS)) {
    const record = await getProject(env, project);
    if (!isMember(record, user.name)) continue;
    await updateProject(env, project, d => { d.members = d.members.filter(m => nameKey(m) !== nameKey(user.name)); return d; });
  }
}
