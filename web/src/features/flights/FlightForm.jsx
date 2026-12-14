import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useProject } from '../../session/ProjectContext.jsx';
import { TRIPS, current } from '../../lib/config.js';
import AirportInput from './AirportInput.jsx';

// 空表单：默认飞到 / 飞离这趟行程的机场（Denver 那趟是 DEN，Dallas 是 DFW），日期是行程的第一天 / 最后一天
function blank(kind) {
  const home = current.P?.airport || '', legs = Object.values(TRIPS);
  const first = legs.map(t => t.checkIn).sort()[0] || '', last = legs.map(t => t.checkOut).sort().pop() || '';
  return { flight: '', date: kind === 'arrival' ? first : last, from: kind === 'arrival' ? '' : home, to: kind === 'arrival' ? home : '', dep: '', arr: '' };
}
const toForm = (f, kind) => (f ? { flight: f.flight, date: f.date, from: f.from.iata, to: f.to.iata, dep: f.dep, arr: f.arr } : blank(kind));
const filled = f => !!f.flight.trim(); // 没填航班号的那一段不存
const lookup = f => 'https://www.google.com/search?q=' + encodeURIComponent(f.flight + ' ' + f.date + ' flight');

function Leg({ title, kind, f, set }) {
  const field = k => ({ value: f[k], onChange: e => set({ ...f, [k]: k === 'flight' ? e.target.value.toUpperCase() : e.target.value }) });
  const input = 'w-full border rounded-lg px-3 py-2';
  return (
    <div className="rounded-2xl border border-white/70 bg-white/50 p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-bold">{title}</h3>
        {f.flight && f.date && <a href={lookup(f)} target="_blank" rel="noopener" className="text-xs text-indigo-600 underline">查航班时间 ↗</a>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="text-xs text-slate-500">航班号</span><input className={input + ' uppercase'} placeholder="UA1234" maxLength={8} {...field('flight')} /></label>
        <label className="block"><span className="text-xs text-slate-500">起飞日期（当地）</span><input type="date" className={input} {...field('date')} /></label>
        <AirportInput label="出发机场" value={f.from} onChange={v => set({ ...f, from: v })} />
        <AirportInput label="到达机场" value={f.to} onChange={v => set({ ...f, to: v })} />
        <label className="block"><span className="text-xs text-slate-500">起飞时间（出发地时间）</span><input type="time" className={input} {...field('dep')} /></label>
        <label className="block"><span className="text-xs text-slate-500">到达时间（到达地时间）</span><input type="time" className={input} {...field('arr')} /></label>
      </div>
    </div>
  );
}

// 填航班：默认填自己的，也可以帮没用这个网站的朋友填
export default function FlightForm({ people, onSaved }) {
  const { name, token, openLogin } = useSession();
  const { members } = useProject();
  // 能帮谁填：这趟行程的成员；自己还不是成员也能填自己的（存了就算加入）
  const whoList = !name || members.includes(name) ? members : [name, ...members];
  const [who, setWho] = useState(name);
  const [arrival, setArrival] = useState(blank('arrival'));
  const [departure, setDeparture] = useState(blank('departure'));
  const [noFlight, setNoFlight] = useState(false);
  const [msg, setMsg] = useState({ text: '', ok: false });
  const [open, setOpen] = useState(false); // 默认折叠：地图才是主角，填表点开标题才展开

  useEffect(() => { if (name && !who) setWho(name); }, [name, who]);
  const mine = people.find(p => p.name === who);
  useEffect(() => { // 切换填谁 / 数据回来时，把已存的航班载入表单
    setArrival(toForm(mine?.arrival, 'arrival')); setDeparture(toForm(mine?.departure, 'departure')); setNoFlight(!!mine?.noFlight); setMsg({ text: '', ok: false });
  }, [who, mine?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    const legOrNull = f => (filled(f) ? f : null);
    const r = await api('/api/flights', 'POST', { name, token, for: who, noFlight, arrival: noFlight ? null : legOrNull(arrival), departure: noFlight ? null : legOrNull(departure) });
    if (r.ok) { setMsg({ text: '保存好了 ✈️', ok: true }); onSaved(r); } else setMsg({ text: r.error || '保存失败', ok: false });
  }

  const myRecord = people.find(p => p.name === name);
  const hint = !name ? '登录后填你的航班' : (myRecord?.arrival || myRecord?.departure || myRecord?.noFlight) ? '你的已经填好了，要改点这里' : '点这里填你的到达 / 离开航班';
  return (
    <section className="glass-card rounded-2xl p-5">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-2 text-left">
        <span className="font-bold text-lg">🧳 填航班</span>
        <span className="text-sm text-slate-500 truncate">{hint}</span>
        <span className="ml-auto shrink-0 text-sm text-slate-400">{open ? '收起 ▴' : '展开 ▾'}</span>
      </button>
      {open && (!name ? (
        <div className="text-center pt-4">
          <p className="text-slate-600 mb-3">登录后填你的航班</p>
          <button onClick={() => openLogin()} className="btn-primary font-bold rounded-xl px-6 py-2">登录</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4 mt-4">
            <select value={who} onChange={e => setWho(e.target.value)} className="border rounded-full px-3 py-1 text-sm">
              {whoList.map(n => <option key={n} value={n}>{n === name ? n + '（我）' : '帮 ' + n + ' 填'}</option>)}
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={noFlight} onChange={e => setNoFlight(e.target.checked)} /> 不坐飞机（开车来 / 本来就在当地）</label>
          </div>
          {!noFlight && (
            <div className="grid md:grid-cols-2 gap-4">
              <Leg title="🛬 到达航班" kind="arrival" f={arrival} set={setArrival} />
              <Leg title="🛫 离开航班" kind="departure" f={departure} set={setDeparture} />
            </div>
          )}
          <div className="flex items-center gap-3 mt-4">
            <button onClick={save} className="btn-primary font-bold rounded-xl px-6 py-2">保存</button>
            <span className={'text-sm ' + (msg.ok ? 'text-emerald-600' : 'text-rose-600')}>{msg.text}</span>
            <span className="text-xs text-slate-400 ml-auto">时间都填机场当地时间（登机牌上的时间），跨时区和红眼航班会自动算</span>
          </div>
        </>
      ))}
    </section>
  );
}
