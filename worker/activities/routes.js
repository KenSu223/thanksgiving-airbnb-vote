// Activity routes: the seeded candidate cards, one vote toggle per
// person (same shape as the listing vote: token identifies the voter,
// sending a name votes, sending name:null takes the vote back), plus
// member-added cards — paste a link and the card is built from the
// page's own title/description — and removing cards.
import { j, uid } from '../lib/http.js';
import { cleanName, getUsers } from '../users/users.js';
import { dedupeVotes, isVoteBy } from '../lib/votes.js';
import { fetchLinkInfo } from './parse.js';
import { getActivities, updateActivities, isSeedId } from './store.js';
import { isMapsLink, expandLink, readLink } from '../food/maps.js';
import { projectOf } from '../config/trips.js';

// Cards members add themselves land in this area group, after the seeded ones.
export const CUSTOM_AREA = '大家添加的';

// A card's location: a display name plus a pin. Both coordinates must be
// real numbers in range; anything else counts as "no location".
export function cleanPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat), lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { place: String(p.place || p.name || '').trim().slice(0, 80), lat, lng };
}

async function handleActivityVote(req, env, url0) {
  const project = projectOf(url0);
  let body = {};
  try { body = await req.json() || {}; } catch (e) { /* ignore */ }
  const { id, token, name } = body;
  if (!id || !token) return j({ ok: false, error: '缺少参数' });
  const me = (await getUsers(env).catch(() => [])).find(u => u.token === token);
  const voterName = name || (me && me.name) || null;
  const out = await updateActivities(env, project, doc => {
    const act = doc.items.find(a => a.id === id);
    if (!act) return { error: '活动不存在' };
    act.votes = dedupeVotes((act.votes || []).filter(v => !isVoteBy(v, token, voterName)));
    let voted = false;
    if (name) {
      act.votes.push({ token: String(token).slice(0, 80), name: String(name).slice(0, 20), at: Date.now() });
      voted = true;
    }
    return { votes: act.votes, voted };
  });
  if (out.error) return j({ ok: false, error: out.error });
  return j({ ok: true, votes: out.votes, voted: out.voted });
}

async function handleActivityAdd(req, env, url0) {
  const project = projectOf(url0);
  let body = {};
  try { body = await req.json() || {}; } catch (e) { /* ignore */ }
  const url = String(body.url || '').trim().slice(0, 1000);
  let parsed;
  try { parsed = new URL(url); } catch (e) { /* handled below */ }
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return j({ ok: false, error: '链接看起来不对，粘一个 http/https 开头的网址' });
  // Fast-path dedupe only — do NOT hold this snapshot across the fetch
  // (same lost-update trap as listing adds: read state again after).
  const pre = await getActivities(env, project);
  if (pre.items.some(a => a.url === url)) return j({ ok: false, error: '这个链接已经在列表里了' });
  // Everything that needs the network happens before the state re-read:
  // a Google Maps link carries its own pin (read it like the food tab
  // does), any other page is read for its title/description.
  let place = cleanPlace(body.place);
  let linkName = '';
  if (isMapsLink(url)) {
    const full = await expandLink(url);
    if (full) {
      const rl = readLink(full);
      linkName = rl.name;
      if (!place && rl.lat != null) place = { place: rl.name, lat: rl.lat, lng: rl.lng };
    }
  }
  const info = linkName ? { ok: true, title: '', blurb: '', img: '' } : await fetchLinkInfo(url);
  const givenTitle = String(body.title || '').trim().slice(0, 120);
  const by = cleanName(body.name);
  const act = {
    id: uid(),
    emoji: '🔗',
    area: CUSTOM_AREA,
    title: givenTitle || linkName || info.title || parsed.hostname.replace(/^www\./, ''),
    blurb: info.blurb || '',
    img: info.img || '',
    url,
    source: by ? '群友添加 · ' + by : '群友添加',
    custom: true,
    createdAt: Date.now(),
    place: place ? place.place : '',
    lat: place ? place.lat : null,
    lng: place ? place.lng : null,
    votes: [],
  };
  // Insert in a transaction with the dedupe check re-run inside: the
  // fetch above was slow, and the fast-path check is not authoritative.
  const out = await updateActivities(env, project, doc => {
    if (doc.items.some(a => a.url === url)) return { error: '这个链接已经在列表里了' };
    doc.items.push(act);
    return { activity: act };
  });
  if (out.error) return j({ ok: false, error: out.error });
  return j({ ok: true, activity: out.activity, parsed: info.ok });
}

async function handleActivityRemove(req, env, url0) {
  const project = projectOf(url0);
  let body = {};
  try { body = await req.json() || {}; } catch (e) { /* ignore */ }
  const out = await updateActivities(env, project, doc => {
    const i = doc.items.findIndex(a => a.id === body.id);
    if (i < 0) return { error: '活动不存在' };
    doc.items.splice(i, 1);
    // A deleted seed card must not come back on the next seed refresh.
    if (isSeedId(body.id, project) && !doc.removedIds.includes(body.id)) doc.removedIds.push(body.id);
    return {};
  });
  if (out.error) return j({ ok: false, error: out.error });
  return j({ ok: true });
}

// Set or clear a card's location pin. place:null (or an invalid place)
// clears it. Same trust model as removing a card: anyone with the link
// can fix a pin.
async function handleActivityPlace(req, env, url0) {
  const project = projectOf(url0);
  let body = {};
  try { body = await req.json() || {}; } catch (e) { /* ignore */ }
  const place = cleanPlace(body.place);
  const out = await updateActivities(env, project, doc => {
    const act = doc.items.find(a => a.id === body.id);
    if (!act) return { error: '活动不存在' };
    act.place = place ? place.place : '';
    act.lat = place ? place.lat : null;
    act.lng = place ? place.lng : null;
    return { activity: act };
  });
  if (out.error) return j({ ok: false, error: out.error });
  return j({ ok: true, activity: out.activity });
}

// Set or clear a card's banner picture. Cards added before the parser
// learned to grab the page's share image wear a plain emoji banner;
// this is the repair path for them. Same trust model as place/remove:
// absolute http(s) URLs only, anything else clears the picture.
async function handleActivityImage(req, env, url0) {
  const project = projectOf(url0);
  let body = {};
  try { body = await req.json() || {}; } catch (e) { /* ignore */ }
  const img = String(body.img || '').trim().slice(0, 1000);
  const out = await updateActivities(env, project, doc => {
    const act = doc.items.find(a => a.id === body.id);
    if (!act) return { error: '活动不存在' };
    act.img = /^https?:\/\//i.test(img) ? img : '';
    return { activity: act };
  });
  if (out.error) return j({ ok: false, error: out.error });
  return j({ ok: true, activity: out.activity });
}

export const routes = {
  'GET /api/activities': async (req, env, url) => j({ ok: true, activities: (await getActivities(env, projectOf(url))).items.map(a => ({ ...a, votes: dedupeVotes(a.votes) })) }),
  'POST /api/activity-vote': handleActivityVote,
  'POST /api/activity-add': handleActivityAdd,
  'POST /api/activity-remove': handleActivityRemove,
  'POST /api/activity-place': handleActivityPlace,
  'POST /api/activity-image': handleActivityImage,
};
