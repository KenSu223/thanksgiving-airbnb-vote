import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { PROJECTS, enterProject } from '../lib/config.js';
import { sameName } from '../lib/format.js';
import { useSession } from './SessionContext.jsx';
import MembersDialog from '../features/projects/MembersDialog.jsx';

// 现在在哪个项目（哪趟旅行）里：它的成员、日期，和改这些的办法。
// 成员是这趟旅行的人：分账和谁分、Secret Angel 抽谁、航班和座位列谁，都是这份名单
// （账号还是全站一份，登录、游戏、聊天不分项目）。
const ProjectContext = createContext(null);
export const useProject = () => useContext(ProjectContext);

// children 是函数：(项目的值, stamp) => 页面。stamp 在项目或它的日期变了时才变，
// 外面拿它当 key，整个项目的页面重新挂载（lib/config.js 的 TRIPS 说明了为什么）。
export function ProjectProvider({ project, children }) {
  const { name, setUsers, ensureName } = useSession();
  const [info, setInfo] = useState(null); // GET /api/project 的回答：{ members, checkIn, checkOut, voteEndsAt, editable, log }
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState(false);
  const P = PROJECTS[project];

  const load = useCallback(async () => {
    try {
      const r = await api('/api/project');
      if (r.ok && r.project === project) { setInfo(r); setFailed(false); } else setFailed(true);
    } catch (e) { setFailed(true); }
  }, [project]);
  useEffect(() => { load(); }, [load]);

  const members = info?.members;
  const isMember = !!name && !!members && members.some(m => sameName(m, name));
  // 别人可能刚加了人、改了日期：切回这个页面时再拿一次。自己还不是成员时，存了什么
  // （选座、填航班……这些会顺便把你加进来）之后也再拿一次。
  const mine = useRef(isMember); mine.current = isMember || !name;
  useEffect(() => {
    let t = null;
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    const onSaved = () => { if (!mine.current) { clearTimeout(t); t = setTimeout(load, 400); } };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('api:saved', onSaved);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('api:saved', onSaved); };
  }, [load]);

  // 服务器的回答：新的成员 / 日期（和可能多了人的账号名单）
  const apply = useCallback(r => {
    if (r && r.members) setInfo(r);
    if (r && r.users) setUsers(r.users);
  }, [setUsers]);
  // 改动都要先登录（记着是谁改的）。返回服务器的回答，没连上返回 { ok: false, error }
  const post = useCallback((path, payload) => new Promise(resolve => {
    ensureName(async me => {
      try {
        const r = await api(path, 'POST', { name: me.name, token: me.token, ...payload });
        apply(r);
        resolve(r);
      } catch (e) { resolve({ ok: false, error: '网络有点问题，稍后再试' }); }
    });
  }), [ensureName, apply]);
  const changeMembers = useCallback(change => post('/api/project/members', change), [post]);
  const saveSettings = useCallback(s => post('/api/project/settings', s), [post]);
  const join = useCallback(() => new Promise(resolve => {
    ensureName(async me => resolve(await changeMembers({ add: [me.name] })));
  }), [ensureName, changeMembers]);

  // 画页面之前把「当前项目」换好（见 lib/config.js）
  const trips = useMemo(() => ({ ...enterProject(project, info) }), [project, info]);
  const first = trips[P.legs[0]];
  const stamp = project + '|' + first.checkIn + '|' + first.checkOut + '|' + (info?.voteEndsAt || '');
  const value = useMemo(() => ({
    project, P, trips, info, members: members || [], isMember, ready: !!info || failed,
    reload: load, changeMembers, saveSettings, join, openMembers: () => setDialog(true),
  }), [project, P, trips, info, members, isMember, failed, load, changeMembers, saveSettings, join]);

  return (
    <ProjectContext.Provider value={value}>
      {children(value, stamp)}
      {dialog && <MembersDialog onClose={() => setDialog(false)} />}
    </ProjectContext.Provider>
  );
}
