import { useEffect, useState } from 'react';
import { useSession } from '../../session/SessionContext.jsx';
import { useProject } from '../../session/ProjectContext.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { sameName } from '../../lib/format.js';
import { datesError } from '../../lib/projects.js';
import './projects.css';

// ISO 时刻 <-> <input type="datetime-local"> 的值（这台设备的当地时间）
const toLocal = iso => {
  if (!iso) return '';
  const d = new Date(iso), p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
};
const when = at => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// 这趟行程的成员（和日期）。没有管理员，和别处一样：登录了谁都能加人、移人、改日期，
// 移人之前先确认，下面记着是谁做的。名单是全站的账号，点亮 = 在这趟行程里。
export default function MembersDialog({ onClose }) {
  const { P, info, members, changeMembers, saveSettings, reload } = useProject();
  const { name, users, loadUsers } = useSession();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ text: '', ok: true });
  const [newName, setNewName] = useState('');
  const [dates, setDates] = useState(null); // 改过才有；没改过跟着服务器的走
  const shown = dates || { checkIn: info?.checkIn || '', checkOut: info?.checkOut || '', voteEndsAt: toLocal(info?.voteEndsAt) };

  useEffect(() => { reload(); loadUsers(); }, [reload, loadUsers]); // 别人可能刚加了人
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isIn = n => members.some(m => sameName(m, n));
  // 名单：全站的账号，加上（万一）成员里有而账号名单还没刷新到的
  const everyone = users.map(u => u.name).concat(members.filter(m => !users.some(u => sameName(u.name, m))));

  async function run(change, done) {
    setBusy(true); setMsg({ text: '', ok: true });
    const r = await change();
    setBusy(false);
    if (r.ok) { if (done) setMsg({ text: done, ok: true }); } else setMsg({ text: r.error || '没成功，再试一次', ok: false });
    return !!r.ok;
  }
  async function toggle(n) {
    if (!isIn(n)) return run(() => changeMembers({ add: [n] }));
    const self = sameName(n, name);
    if (!await confirm({
      title: self ? '退出「' + P.name + '」？' : '把 ' + n + ' 移出「' + P.name + '」？',
      message: (self ? '你' : 'TA ') + '不会再出现在这趟行程的分账、航班、座位、Secret Angel 名单里：座位会空出来，已经抽过签的话会从圈里拿掉。账号还在，随时能加回来。会记下是你做的。',
      confirmText: self ? '退出' : '移出', danger: true,
    })) return;
    run(() => changeMembers({ remove: [n] }));
  }
  async function addNew() {
    const n = newName.trim();
    if (!n) return;
    if (await run(() => changeMembers({ add: [n] }), n + ' 加进来了')) setNewName('');
  }
  async function saveDates() {
    const wrong = datesError(shown.checkIn, shown.checkOut);
    if (wrong) { setMsg({ text: wrong, ok: false }); return; }
    const voteEndsAt = shown.voteEndsAt ? new Date(shown.voteEndsAt).toISOString() : '';
    if (await run(() => saveSettings({ checkIn: shown.checkIn, checkOut: shown.checkOut, voteEndsAt }), '日期存好了')) setDates(null);
  }

  const field = 'w-full border-2 border-slate-200 focus:border-indigo-400 outline-none rounded-xl px-3 py-2 bg-white/80 text-sm';
  return (
    <div className="login-fade fixed inset-0 z-[48] flex items-center justify-center bg-slate-950/45 px-4 backdrop-blur-[3px]" onClick={onClose}>
      <div className="login-pop glass-sheet mem-sheet relative w-full max-w-lg rounded-[28px] px-6 py-6" role="dialog" aria-modal="true" aria-label={P.name + ' 的成员'}
        onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="关闭" className="login-close absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full bg-white/60 text-slate-500 hover:bg-white hover:text-slate-800">✕</button>
        <div className="mb-4 pr-10">
          <h3 className="text-xl font-extrabold leading-tight">{P.emoji} {P.name}</h3>
          <p className="mt-0.5 text-sm text-slate-500">这趟行程的成员{info?.editable ? '和日期' : ''} · 登录了谁都能改，下面记着是谁改的</p>
        </div>

        <h4 className="mb-2 flex items-baseline justify-between text-sm font-bold">
          <span>👥 成员 <span className="font-medium text-slate-400">{members.length} 人</span></span>
          <span className="text-xs font-medium text-slate-400">点名字加进来 / 移出去</span>
        </h4>
        <div className="mem-list">
          {everyone.map(n => (
            <button key={n} type="button" disabled={busy} onClick={() => toggle(n)} aria-pressed={isIn(n)} className={'mem-pill' + (isIn(n) ? ' on' : '')}>
              <span className="avatar" aria-hidden="true">{Array.from(n)[0].toUpperCase()}</span>{n}{sameName(n, name) ? '（我）' : ''}{isIn(n) ? ' ✓' : ''}
            </button>
          ))}
          {!everyone.length && <span className="text-sm text-slate-400">还没有人注册</span>}
        </div>
        <div className="mt-3 flex gap-2">
          <input value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && addNew()} maxLength={20}
            className={field} placeholder="加一个还没注册的人，写名字" aria-label="新成员的名字" />
          <button onClick={addNew} disabled={busy || !newName.trim()} className="btn-primary shrink-0 rounded-xl px-5 py-2 font-bold text-white">加上</button>
        </div>

        {info?.editable && (
          <div className="mt-5 border-t border-white/60 pt-4">
            <h4 className="mb-2 text-sm font-bold">📅 日期</h4>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">到达（入住）</span>
                <input type="date" className={field} value={shown.checkIn} onChange={e => setDates({ ...shown, checkIn: e.target.value })} /></label>
              <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">离开（退房）</span>
                <input type="date" className={field} value={shown.checkOut} onChange={e => setDates({ ...shown, checkOut: e.target.value })} /></label>
              <label className="col-span-2 block"><span className="mb-1 block text-xs font-medium text-slate-500">住宿投票截止（你这里的时间；不填就一直开着）</span>
                <input type="datetime-local" className={field} value={shown.voteEndsAt} onChange={e => setDates({ ...shown, voteEndsAt: e.target.value })} /></label>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <button onClick={saveDates} disabled={busy || !dates} className="btn-primary rounded-xl px-5 py-2 font-bold text-white">保存日期</button>
              <span className="text-xs text-slate-400">住宿的实时价格、天气、日程都按这几天算；人数按成员数算</span>
            </div>
          </div>
        )}

        {msg.text && <p className={'mt-3 text-sm font-medium ' + (msg.ok ? 'text-emerald-600' : 'text-rose-600')} role="status">{msg.text}</p>}

        {info?.log?.length > 0 && (
          <ul className="mt-4 space-y-0.5 border-t border-white/60 pt-3 text-xs text-slate-500">
            {info.log.map(l => <li key={l.at + l.what}>{when(l.at)} · <b className="text-slate-700">{l.by}</b> {l.what}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
