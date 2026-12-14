import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { PROJECTS } from '../../lib/config.js';
import { dateLabel } from '../../lib/projects.js';
import { sameName } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import './projects.css';

const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const daysTo = date => Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000);
// 还有几天 / 进行中 / 已结束
function statusOf(p) {
  if (!p.checkIn) return null;
  if (today() > p.checkOut) return { text: '已结束', tone: 'bg-slate-100 text-slate-500' };
  if (today() >= p.checkIn) return { text: '进行中', tone: 'bg-emerald-100 text-emerald-700' };
  const n = daysTo(p.checkIn);
  return { text: n === 1 ? '明天出发' : '还有 ' + n + ' 天', tone: 'bg-amber-100 text-amber-700' };
}

// 选项目：每趟旅行一张卡片（什么时候、谁去），点一下进去。每趟旅行有自己的成员和
// 自己的一套页面（住宿、航班、用车、日程、待办、餐厅、活动、礼物、分账）；账号、游戏、聊天是共用的。
export default function ProjectsPage({ onPick }) {
  const { name } = useSession();
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true;
    api('/api/projects').then(r => { if (live && r.ok) setList(r.projects); }).catch(() => {});
    return () => { live = false; };
  }, [name]); // 登录 / 新注册之后成员可能变了

  // 最近的一趟在前面；服务器还没回来时先按配置里的日期排
  const cards = Object.keys(PROJECTS).map(key => {
    const got = list && list.find(p => p.project === key);
    return { key, P: PROJECTS[key], checkIn: got?.checkIn || PROJECTS[key].checkIn || '', checkOut: got?.checkOut || PROJECTS[key].checkOut || '', members: got ? got.members : null };
  }).sort((a, b) => (b.checkIn || '0').localeCompare(a.checkIn || '0'));

  return (
    <div className="proj-page">
      <div className="mb-8 max-w-xl text-center">
        <h1 className="text-3xl font-black tracking-tight">去哪一趟？</h1>
        <p className="mt-2 text-slate-600">每趟旅行有自己的成员和自己的一套：住宿投票、航班、用车、日程、待办、餐厅、活动、礼物、分账。账号、游戏和聊天是大家共用的。</p>
      </div>
      <div className="proj-grid">
        {cards.map(({ key, P, checkIn, checkOut, members }) => {
          const st = statusOf({ checkIn, checkOut });
          const mine = !!name && !!members && members.some(m => sameName(m, name));
          return (
            <button key={key} type="button" onClick={() => onPick(key)} className={'proj-card glass-card proj-' + key} aria-label={'进入 ' + P.name}>
              {mine && <span className="proj-here chip !m-0">你在里面 ✓</span>}
              <span className="proj-emoji" aria-hidden="true">{P.emoji}</span>
              <span className="mt-3 block text-xl font-extrabold leading-tight">{P.name}</span>
              <span className="mt-1 block text-sm text-slate-500">
                {P.tag}{checkIn ? ' · ' + dateLabel(checkIn, checkOut) : ''}
                {st && <span className={'ml-2 rounded-full px-2 py-0.5 text-xs font-bold ' + st.tone}>{st.text}</span>}
              </span>
              <span className="proj-faces">
                {members === null ? <span className="text-sm text-slate-400">…</span>
                  : members.length === 0 ? <span className="text-sm text-slate-400">还没有人加入，进去点「加入」</span>
                  : <>
                    {members.slice(0, 7).map(m => <span key={m} className="avatar" title={m}>{Array.from(m)[0].toUpperCase()}</span>)}
                    <span className="ml-2 text-sm font-medium text-slate-500">{members.length} 人</span>
                  </>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
