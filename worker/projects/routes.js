// Projects: the trips this site is used for (web/src/lib/projects.js), who is
// in each, and — for a project whose dates are set in the app — its dates and
// vote deadline. Everyone has the same rights, as everywhere else: anyone
// signed in can add or take off a member or change the dates; the page asks
// first, and each change is logged with who made it.
import { j } from '../lib/http.js';
import { PROJECTS, PROJECT_KEYS, projectOf } from '../config/trips.js';
import { datesError } from '../../web/src/lib/projects.js';
import { addUsers, canonName, cleanName, nameKey, publicUsers, sameName } from '../users/users.js';
import { getRoster, isMember, membersOf, note, settingsOf, updateProject } from './store.js';
import { getSplit } from '../split/store.js';
import { dropMemberFromAngel } from '../angel/routes.js';
import { dropMemberFromCars } from '../cars/routes.js';

const MAX_AT_ONCE = 40;
const byName = (a, b) => a.localeCompare(b, 'zh-CN');

function view(project, users, record) {
  return {
    ok: true, project, editable: !!PROJECTS[project].editable,
    members: membersOf(users, record).map(u => u.name).sort(byName),
    ...settingsOf(project, record),
    log: record.log.slice(-10).reverse(),
  };
}
const show = async (env, project, extra) => {
  const { users, record } = await getRoster(env, project);
  return j({ ...view(project, users, record), ...extra });
};

async function readBody(req) { try { return await req.json() || {}; } catch (e) { return {}; } }
// The caller, if their name and token match the user list.
async function caller(env, project, b) {
  const { users } = await getRoster(env, project);
  const user = users.find(u => sameName(u.name, cleanName(b.name)));
  return user && b.token && user.token === b.token ? user : null;
}
const names = list => [...new Set((Array.isArray(list) ? list : []).map(cleanName).filter(Boolean))].slice(0, MAX_AT_ONCE);

// Every project with who is in it and when it is: what the picker shows.
async function handleList(req, env) {
  const projects = [];
  for (const project of PROJECT_KEYS) {
    const { users, record } = await getRoster(env, project);
    const { log, ok, ...rest } = view(project, users, record);
    projects.push(rest);
  }
  return j({ ok: true, projects });
}

// Add people to the project, or take them off. A name nobody has yet gets an
// account (someone who won't use the site can still split bills and be drawn),
// as adding a member always did. Taking someone off frees their car seat and
// takes them out of the gift circle; it is refused while they are on an
// expense, so nobody with money in the ledger drops off the page.
async function handleMembers(req, env, url) {
  const project = projectOf(url);
  const b = await readBody(req);
  const me = await caller(env, project, b);
  if (!me) return j({ ok: false, error: '先登录' });
  const add = names(b.add), remove = names(b.remove).filter(n => !add.some(a => sameName(a, n)));
  let users = null;
  if (add.length) {
    users = await addUsers(env, add);
    const canon = add.map(n => canonName(users, n));
    const self = canon.length === 1 && sameName(canon[0], me.name);
    await updateProject(env, project, d => {
      const fresh = canon.filter(n => !isMember(d, n));
      d.members.push(...fresh);
      if (fresh.length) note(d, me.name, self ? '加入了' : '加了 ' + fresh.join('、'));
      return d;
    });
  }
  if (remove.length) {
    const ledger = await getSplit(env, project);
    const owing = remove.filter(n => ledger.expenses.some(e => sameName(e.paidBy, n) || (e.splitAmong || []).some(x => sameName(x, n))));
    if (owing.length) return show(env, project, { ok: false, error: owing.join('、') + ' 在分账里还有账，不能移出（先把那几笔改掉或删掉）' });
    const gone = [];
    await updateProject(env, project, d => {
      gone.length = 0;
      for (const n of remove) {
        const i = d.members.findIndex(m => nameKey(m) === nameKey(n));
        if (i >= 0) gone.push(d.members.splice(i, 1)[0]);
      }
      if (gone.length) note(d, me.name, gone.length === 1 && sameName(gone[0], me.name) ? '退出了' : '移出了 ' + gone.join('、'));
      return d;
    });
    for (const n of gone) {
      await dropMemberFromAngel(env, project, n);
      await dropMemberFromCars(env, project, n);
    }
  }
  return show(env, project, users ? { users: publicUsers(users) } : {});
}

// Dates and the vote deadline, for a project that sets them in the app.
// voteEndsAt: an instant ('2026-12-20T06:00:00Z'), or empty for no deadline.
async function handleSettings(req, env, url) {
  const project = projectOf(url);
  const b = await readBody(req);
  const me = await caller(env, project, b);
  if (!me) return j({ ok: false, error: '先登录' });
  if (!PROJECTS[project].editable) return j({ ok: false, error: '这次行程的日期是定好的，不能在这里改' });
  const checkIn = String(b.checkIn || ''), checkOut = String(b.checkOut || '');
  const wrong = datesError(checkIn, checkOut);
  if (wrong) return j({ ok: false, error: wrong });
  let voteEndsAt = null;
  if (b.voteEndsAt) {
    const t = Date.parse(b.voteEndsAt);
    if (isNaN(t)) return j({ ok: false, error: '投票截止时间格式不对' });
    voteEndsAt = new Date(t).toISOString();
  }
  await updateProject(env, project, d => {
    const before = settingsOf(project, d);
    const said = [];
    if (before.checkIn !== checkIn || before.checkOut !== checkOut) said.push('日期改成 ' + checkIn.slice(5).replace('-', '/') + '–' + checkOut.slice(5).replace('-', '/'));
    if ((before.voteEndsAt || null) !== voteEndsAt) said.push(voteEndsAt ? '住宿投票截止时间定了' : '取消了住宿投票的截止时间');
    Object.assign(d, { checkIn, checkOut, voteEndsAt });
    if (said.length) note(d, me.name, said.join('，'));
    return d;
  });
  return show(env, project);
}

export const routes = {
  'GET /api/projects': handleList,
  'GET /api/project': (req, env, url) => show(env, projectOf(url)),
  'POST /api/project/members': handleMembers,
  'POST /api/project/settings': handleSettings,
};
