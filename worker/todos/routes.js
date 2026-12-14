// To-dos: anything the group needs done — before the trip, during it, or
// after. Anyone signed in can add one and assign people to it; anyone can
// pick up a task themselves (我来) or drop out of one, and tick it done.
// Editing, assigning and deleting is for whoever added it (everyone has the same rights).
// Anyone signed in can comment on a task and reply to a comment; replies sit
// one level under the comment that started the thread (a reply to a reply joins
// that thread, remembering whom it answered). You delete only your own; a
// comment that already has replies leaves a 「删掉了」 marker so they keep context.
//
// One list per project (?p=…). Stored in the store (worker/store) under
// todos:v1 for the first project and todos:<project>:v1 for the others:
//   { items: [{ id, title, note, phase, due, assignees: [userKey], byKey, at,
//               doneAt, doneByKey,
//               comments: [{ id, byKey, text, at, replyTo, replyToKey, deleted }] }] }
//   replyTo is the id of the thread's first comment (null for that comment).
// userKey is the lowercased account name. Writes are version-checked
// (lib/store.js), so two people picking up the same task at once both land.
import { j, uid } from '../lib/http.js';
import { readDoc, transact } from '../lib/store.js';
import { cleanName, sameName } from '../users/users.js';
import { PROJECT_KEYS, docKey, projectOf } from '../config/trips.js';
import { addMembers, getRoster } from '../projects/store.js';

const docOf = project => docKey('todos', project);
export const PHASES = ['pre', 'during', 'post'];
const MAX_ITEMS = 300;
const MAX_COMMENTS = 200, MAX_COMMENT = 500; // per task; characters per comment

const normalize = d => {
  if (!d || typeof d !== 'object') d = {};
  if (!Array.isArray(d.items)) d.items = [];
  return d;
};
const getDoc = async (env, project) => normalize((await readDoc(env, docOf(project))).doc);
async function update(env, project, fn) {
  return transact(env, docOf(project), async doc => {
    const d = normalize(doc);
    const result = (await fn(d)) || {};
    return result.error ? { result } : { doc: d, result };
  });
}

// users: every account (names on old tasks still resolve); members: who can be
// put on a task in this project.
async function caller(env, project, name, token) {
  const { users, members } = await getRoster(env, project);
  const user = users.find(u => sameName(u.name, cleanName(name)));
  return user && token && user.token === token ? { users, members, key: user.name.toLowerCase(), me: user.name } : { users, members };
}
const keyOf = (users, name) => { const u = users.find(x => sameName(x.name, cleanName(name))); return u ? u.name.toLowerCase() : null; };

export function view(d, users) {
  const nameOf = k => (users.find(u => u.name.toLowerCase() === k) || { name: k }).name;
  return {
    ok: true,
    items: d.items.map(t => ({
      id: t.id, title: t.title, note: t.note || '', phase: t.phase, due: t.due || '',
      assignees: (t.assignees || []).map(nameOf), by: nameOf(t.byKey), at: t.at,
      done: !!t.doneAt, doneAt: t.doneAt || null, doneBy: t.doneByKey ? nameOf(t.doneByKey) : '',
      comments: (t.comments || []).map(c => ({ id: c.id, by: c.deleted ? '' : nameOf(c.byKey), text: c.deleted ? '' : c.text, at: c.at,
        replyTo: c.replyTo || null, replyToName: c.replyToKey ? nameOf(c.replyToKey) : '', deleted: !!c.deleted })),
    })),
  };
}

// Title / note / phase / due from a request, validated. { error } or { fields }.
function readFields(b, partial) {
  const f = {};
  if (!partial || 'title' in b) {
    f.title = String(b.title || '').trim().slice(0, 120);
    if (!f.title) return { error: '写一下要做什么' };
  }
  if (!partial || 'note' in b) f.note = String(b.note || '').trim().slice(0, 500);
  if (!partial || 'phase' in b) {
    f.phase = PHASES.includes(b.phase) ? b.phase : 'pre';
  }
  if (!partial || 'due' in b) {
    const due = String(b.due || '');
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: '日期格式不对' };
    f.due = due;
  }
  return { fields: f };
}
// Names -> known user keys (unknown names are dropped), no repeats.
const readAssignees = (users, list) => [...new Set((Array.isArray(list) ? list : []).map(n => keyOf(users, n)).filter(Boolean))].slice(0, 20);

async function body(req) { try { return await req.json() || {}; } catch (e) { return {}; } }
const reply = async (env, project, users, out) => (out && out.error
  ? j({ ...view(await getDoc(env, project), users), ok: false, error: out.error })
  : j(view(await getDoc(env, project), users)));

async function handleGet(req, env, url) {
  const project = projectOf(url);
  return j(view(await getDoc(env, project), (await getRoster(env, project)).users));
}

async function handleAdd(req, env, url) {
  const project = projectOf(url);
  const b = await body(req);
  const { users, members, key } = await caller(env, project, b.name, b.token);
  if (!key) return j({ ok: false, error: '先登录再加待办' });
  const r = readFields(b, false);
  if (r.error) return j({ ok: false, error: r.error });
  const item = { id: uid(), ...r.fields, assignees: readAssignees(members, b.assignees), byKey: key, at: Date.now(), doneAt: null, doneByKey: null };
  const out = await update(env, project, d => {
    if (d.items.length >= MAX_ITEMS) return { error: '待办太多了，先清掉一些做完的' };
    d.items.unshift(item);
    return { id: item.id };
  });
  return reply(env, project, users, out);
}

// One task, changed by someone signed in. fn(item, key) returns { error } or nothing.
async function onItem(req, env, url, fn, joins) {
  const project = projectOf(url);
  const b = await body(req);
  const { users, members, key, me } = await caller(env, project, b.name, b.token);
  if (!key) return j({ ok: false, error: '先登录' });
  if (joins && joins(b)) await addMembers(env, project, [me]); // taking a task on is being on the trip
  const out = await update(env, project, d => {
    const t = d.items.find(x => x.id === b.id);
    if (!t) return { error: '这条待办不在了' };
    return fn(t, key, b, members, d);
  });
  return reply(env, project, users, out);
}
const canEdit = (t, key) => key === t.byKey;

// Pick up a task (我来) or drop out of it.
const handleClaim = (req, env, url) => onItem(req, env, url, (t, key, b) => {
  const set = new Set(t.assignees || []);
  if (b.claim === false) set.delete(key); else set.add(key);
  t.assignees = [...set];
}, b => b.claim !== false);

// Set who's on it (whoever added it): members of the project only.
const handleAssign = (req, env, url) => onItem(req, env, url, (t, key, b, users) => {
  if (!canEdit(t, key)) return { error: '只有加这条的人能指派' };
  t.assignees = readAssignees(users, b.assignees);
});

// Tick done / not done — anyone (it's the group's list).
const handleDone = (req, env, url) => onItem(req, env, url, (t, key, b) => {
  if (b.done === false) { t.doneAt = null; t.doneByKey = null; return; }
  t.doneAt = Date.now(); t.doneByKey = key;
});

const handleEdit = (req, env, url) => onItem(req, env, url, (t, key, b) => {
  if (!canEdit(t, key)) return { error: '只有加这条的人能改' };
  const r = readFields(b, true);
  if (r.error) return r;
  Object.assign(t, r.fields);
});

const handleDelete = (req, env, url) => onItem(req, env, url, (t, key, b, users, d) => {
  if (!canEdit(t, key)) return { error: '只有加这条的人能删' };
  d.items = d.items.filter(x => x.id !== t.id);
});

// Comment on a task, or reply ({ replyTo: commentId }).
const handleComment = (req, env, url) => onItem(req, env, url, (t, key, b) => {
  const text = String(b.text || '').trim().slice(0, MAX_COMMENT);
  if (!text) return { error: '写点什么再发' };
  t.comments = t.comments || [];
  if (t.comments.length >= MAX_COMMENTS) return { error: '这条的评论太多了' };
  let replyTo = null, replyToKey = null;
  if (b.replyTo) {
    const to = t.comments.find(c => c.id === b.replyTo);
    if (!to) return { error: '你要回复的评论不在了' };
    replyTo = to.replyTo || to.id; // a reply to a reply joins that thread
    replyToKey = to.deleted ? null : to.byKey;
  }
  t.comments.push({ id: uid(), byKey: key, text, at: Date.now(), replyTo, replyToKey });
});

// Delete your own comment (one with replies stays as a 「删掉了」 marker).
const handleCommentDelete = (req, env, url) => onItem(req, env, url, (t, key, b) => {
  const list = t.comments || [];
  const c = list.find(x => x.id === b.commentId);
  if (!c || c.deleted) return { error: '这条评论不在了' };
  if (c.byKey !== key) return { error: '只能删自己的评论' };
  dropComment(t, c);
});
function dropComment(t, c) {
  if (!c.replyTo && t.comments.some(x => x.replyTo === c.id)) Object.assign(c, { deleted: true, text: '', byKey: null });
  else t.comments = t.comments.filter(x => x !== c);
  // a 「删掉了」 marker whose replies are all gone goes too
  t.comments = t.comments.filter(x => !x.deleted || t.comments.some(y => y.replyTo === x.id));
}

// A retired account (users/retire.js): off every task, their comments gone; tasks they added stay.
export async function scrubUserFromTodos(env, user) {
  const key = user.name.toLowerCase();
  for (const project of PROJECT_KEYS) await update(env, project, d => {
    for (const t of d.items) {
      t.assignees = (t.assignees || []).filter(k => k !== key);
      if (t.doneByKey === key) t.doneByKey = null;
      for (const c of (t.comments || []).filter(x => x.byKey === key)) dropComment(t, c);
      for (const c of t.comments || []) if (c.replyToKey === key) c.replyToKey = null;
    }
  });
}

export const routes = {
  'GET /api/todos': handleGet,
  'POST /api/todos': handleAdd,
  'POST /api/todos/claim': handleClaim,
  'POST /api/todos/assign': handleAssign,
  'POST /api/todos/done': handleDone,
  'POST /api/todos/edit': handleEdit,
  'POST /api/todos/delete': handleDelete,
  'POST /api/todos/comment': handleComment,
  'POST /api/todos/comment-delete': handleCommentDelete,
};
