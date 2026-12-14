// JSON calls to the worker. api('/api/x') is a GET; pass a body to POST.
// An answer of 先登录… means this page's sign-in no longer works: the session
// checks itself (session/SessionContext.jsx) and quietly signs back in, or asks
// for the PIN.
//
// Every call says which project (trip) the page is in, as ?p=…: the worker
// keeps each project's expenses, flights, cars… apart. The router sets it
// (lib/useHashRoute.js) before anything in the project is drawn; on the project
// picker there is none and it sends p=-.
let project = null;
export const setApiProject = p => { project = p || null; };

export async function api(path, method, body) {
  const url = path + (path.includes('?') ? '&' : '?') + 'p=' + encodeURIComponent(project || '-');
  const r = await fetch(url, { method: method || 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (data && data.ok === false && /先登录/.test(data.error || '')) signedOut();
  // Something was saved: a few saves also put you on the trip (taking a seat,
  // saving a flight…), so whoever shows the member list can look again.
  if (body && data && data.ok !== false) { try { window.dispatchEvent(new Event('api:saved')); } catch (e) { /* not in a browser */ } }
  return data;
}
// Something (a request, a socket) was refused with 先登录…: ask the session to check itself.
export const signedOut = () => { try { window.dispatchEvent(new Event('session:check')); } catch (e) { /* not in a browser */ } };
