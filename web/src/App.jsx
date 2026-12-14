import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SessionProvider, useSession } from './session/SessionContext.jsx';
import { PresenceProvider } from './session/PresenceContext.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { ConfirmProvider } from './components/ConfirmDialog.jsx';
import Splash from './components/Splash.jsx';
import { Sidebar, BottomNav } from './components/Nav.jsx';
import Header from './components/Header.jsx';
import AccountButton from './components/AccountButton.jsx';
import LoginModal from './components/LoginModal.jsx';
import BindNag from './components/BindNag.jsx';
import PollFab from './components/PollFab.jsx';
import ChatFab from './components/ChatFab.jsx';
import HuntView from './features/hunt/HuntView.jsx';
import SplitView from './features/split/SplitView.jsx';
import GamesView from './features/games/GamesView.jsx';
import FoodView from './features/food/FoodView.jsx';
import AngelView from './features/angel/AngelView.jsx';
import FlightsView from './features/flights/FlightsView.jsx';
import ActivitiesView from './features/activities/ActivitiesView.jsx';
import CalendarView from './features/calendar/CalendarView.jsx';
import CarsView from './features/cars/CarsView.jsx';
import TodosView from './features/todos/TodosView.jsx';
import ProjectsPage from './features/projects/ProjectsPage.jsx';
import { ProjectProvider, useProject } from './session/ProjectContext.jsx';
import { PROJECTS } from './lib/config.js';
import { useHashRoute } from './lib/useHashRoute.js';

// 每个页面一直挂着（切走只是藏起来），回来时房源、地图、牌桌都还在；切回来时淡入一下。
// animKey 变了（比如在选房/餐厅页切换行程）时，内容再柔和上浮一次，换清单不闪烁
function replayEnter(el, cls) {
  el.classList.remove('view-enter', 'trip-enter');
  void el.offsetWidth;
  el.classList.add(cls);
}
function Pane({ active, animKey, children }) {
  const ref = useRef(null);
  const prev = useRef(null);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = { active, animKey };
    if (!before || !active || !ref.current) return;
    if (!before.active) replayEnter(ref.current, 'view-enter');
    else if (before.animKey !== animKey) replayEnter(ref.current, 'trip-enter');
  }, [active, animKey]);
  return <div ref={ref} hidden={!active}>{children}</div>;
}

// 一个项目（一趟旅行）里的所有页面。项目或它的日期变了，App 给它换 key，整块重新挂载
function Shell({ view, trip, setRoute }) {
  const { ready } = useProject();
  const goView = v => { if (v === view) return; setRoute({ view: v }); window.scrollTo({ top: 0 }); };
  const toProjects = () => { setRoute({ project: null }); window.scrollTo({ top: 0 }); };

  return (
    <div className="md:flex min-h-screen">
      <Sidebar view={view} onView={goView} onProjects={toProjects} />
      <BottomNav view={view} onView={goView} />
      <div className="flex-1 min-w-0 pb-24 md:pb-0">
        <Header view={view} trip={trip} onTrip={t => setRoute({ trip: t })} onView={goView} onProjects={toProjects} />
        <main className="max-w-6xl mx-auto px-4 py-6">
          {/* 成员和日期拿到了再画页面：每页一挂上就按对的日期、对的名单去取数据 */}
          {!ready ? <p className="text-slate-400 text-center py-10">加载中…</p> : (
            <>
              <Pane active={view === 'calendar'}><CalendarView active={view === 'calendar'} /></Pane>
              <Pane active={view === 'hunt'} animKey={trip}><HuntView trip={trip} active={view === 'hunt'} /></Pane>
              <Pane active={view === 'food'} animKey={trip}><FoodView trip={trip} active={view === 'food'} /></Pane>
              <Pane active={view === 'split'}><SplitView active={view === 'split'} /></Pane>
              <Pane active={view === 'games'}><GamesView active={view === 'games'} /></Pane>
              <Pane active={view === 'angel'}><AngelView active={view === 'angel'} /></Pane>
              <Pane active={view === 'flights'}><FlightsView active={view === 'flights'} /></Pane>
              <Pane active={view === 'cars'}><CarsView active={view === 'cars'} /></Pane>
              <Pane active={view === 'todos'}><TodosView active={view === 'todos'} /></Pane>
              <Pane active={view === 'activities'}><ActivitiesView active={view === 'activities'} /></Pane>
            </>
          )}
          <p className="md:hidden text-center text-slate-400 text-sm mt-10 mb-6">有链接的人都能加房源、投票、记账 · 数据实时共享</p>
        </main>
      </div>
    </div>
  );
}

// 最外面：开场动画、登录、悬浮球是全站的；中间要么是选项目的页面，要么是一个项目
function Root() {
  const [{ project, trip, view }, setRoute] = useHashRoute();
  const { name, openLogin } = useSession();
  const [splashDone, setSplashDone] = useState(false);
  const askedOnce = useRef(false);

  // 开场动画收走后，还没登录的人弹一次登录框
  useEffect(() => {
    if (!splashDone || askedOnce.current) return;
    askedOnce.current = true;
    if (!name) openLogin();
  }, [splashDone, name, openLogin]);

  // 浏览器标签页的名字跟着项目走
  useEffect(() => { document.title = (project ? PROJECTS[project].name : '我们的旅行') + ' · 选房 + 分账'; }, [project]);

  return (
    <>
      <Splash project={project} onDone={() => setSplashDone(true)} />
      {project
        ? <ProjectProvider key={project} project={project}>{(_, stamp) => <Shell key={stamp} view={view} trip={trip} setRoute={setRoute} />}</ProjectProvider>
        : <ProjectsPage onPick={p => { setRoute({ project: p }); window.scrollTo({ top: 0 }); }} />}
      <AccountButton />
      <LoginModal />
      <BindNag />
      <PollFab />
      <ChatFab />
    </>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <PresenceProvider>
        <ToastProvider>
          <ConfirmProvider>
            <Root />
          </ConfirmProvider>
        </ToastProvider>
      </PresenceProvider>
    </SessionProvider>
  );
}
