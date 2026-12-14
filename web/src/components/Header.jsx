import { VIEWS } from '../lib/config.js';
import { useSession } from '../session/SessionContext.jsx';
import { useProject } from '../session/ProjectContext.jsx';
import { SubTabs } from './Nav.jsx';
import './header.css';
import '../features/projects/projects.css';

// 页面标题。按行程分的页面（选房）才显示行程标签页和日期人数；分账、21 点不分段。
// 手机上标题上面一行是这趟行程的名字（点一下换行程）和成员，标题下面是这一组的几页（SubTabs）；电脑上这些在侧栏。
// 登录了但还不在这趟行程的成员里：标题下面一条「加入」。
export default function Header({ view, trip, onTrip, onView, onProjects }) {
  const { name } = useSession();
  const { project, P, trips, members, isMember, ready, info, join, openMembers } = useProject();
  const V = VIEWS[view], T = trips[trip] || trips[P.legs[0]];
  const sub = (V.subs && V.subs[project]) || V.sub;
  return (
    <header className="app-header px-6 py-7 md:py-8">
      <div className="max-w-6xl mx-auto">
        <div className="md:hidden flex flex-wrap gap-1.5 mb-3 pr-24">
          <button className="proj-chip" onClick={onProjects} title="换一趟行程"><span aria-hidden="true">{P.emoji}</span><span className="nm">{P.short}</span><span aria-hidden="true">⇄</span></button>
          <button className="proj-chip" onClick={openMembers} title="这趟行程的成员"><span aria-hidden="true">👥</span>{members.length}</button>
        </div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{V.nav}<span className="ml-3 font-medium text-slate-400 text-xl md:text-2xl">{V.navSub}</span></h1>
        <SubTabs view={view} onView={onView} />
        <p className="mt-2 text-slate-600">{(V.tripScoped ? T.date + ' · ' + T.people + '人 · 住' + T.nights + '晚 · ' : '') + sub}</p>
        {V.tripScoped && Object.keys(trips).length > 1 && (
          <nav className="mt-5 flex flex-wrap gap-2" aria-label="行程">
            {Object.entries(trips).map(([k, t]) => (
              <button key={k} className={'trip-tab rounded-full px-5 py-2 font-bold' + (k === trip ? ' active' : '')} aria-current={k === trip ? 'true' : undefined} onClick={() => onTrip(k)}>
                {t.date} <span className="font-normal text-sm opacity-80">· {t.people}人 · {t.nights}晚</span>
              </button>
            ))}
          </nav>
        )}
        {V.tripScoped && info?.editable && (
          <button onClick={openMembers} className="mt-3 text-sm font-medium text-indigo-600 hover:underline">📅 改日期 / 成员</button>
        )}
        {name && ready && info && !isMember && (
          <div className="glass-warn mt-4 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm" role="status">
            <span>你还不在「{P.name}」的成员里{members.length ? '' : '（现在还没有人）'}：加入之后，分账、航班、座位、Secret Angel 的名单里才有你。</span>
            <button onClick={join} className="btn-primary shrink-0 rounded-full px-5 py-1.5 font-bold text-white">加入这趟行程</button>
          </div>
        )}
      </div>
    </header>
  );
}
