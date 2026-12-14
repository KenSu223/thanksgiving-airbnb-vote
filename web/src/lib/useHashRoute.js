import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_PROJECT, LEGS, PROJECTS, VIEWS } from './config.js';
import { isProject } from './projects.js';
import { setApiProject } from './api.js';
import { load, save } from './storage.js';

// Where the page is lives in the URL hash, so a link opens the same place:
//   #nov26 or #nov26/split   a leg of a project, and a page in it (the leg says which project)
//   #projects                the project picker
// With no hash the page opens the project this device was in last
// (localStorage `project`), or the picker when it has never been in one.
// A device that has never picked a project and arrives on a link to the first
// project (every bookmark from before there were projects) sees the picker
// once, so people find out there is more than one trip now.
const PICKER = { project: null, trip: null, view: 'hunt' };
const inProject = (project, view) => ({ project, trip: PROJECTS[project].legs[0], view: view || 'hunt' });

function parse() {
  const [t, raw] = location.hash.slice(1).split('/');
  const v = raw === 'blackjack' ? 'games' : raw; // old links to the Blackjack tab open the Gameroom
  const last = load('project'), known = isProject(last), leg = Object.hasOwn(LEGS, t) ? LEGS[t] : null;
  let r = PICKER;
  if (leg && (known || leg.project !== DEFAULT_PROJECT)) r = { project: leg.project, trip: t, view: Object.hasOwn(VIEWS, v || '') ? v : 'hunt' };
  else if (t !== 'projects' && !leg && known) r = inProject(last);
  if (r.project) save('project', r.project);
  setApiProject(r.project);
  return r;
}
const hashOf = r => (r.project ? '#' + r.trip + (r.view === 'hunt' ? '' : '/' + r.view) : '#projects');

export function useHashRoute() {
  const [route, setRoute] = useState(parse);
  // update({ view }) / update({ trip }) move inside the project;
  // update({ project }) enters one (or, with null, goes back to the picker).
  const update = useCallback(next => {
    setRoute(prev => {
      const r = 'project' in next ? (next.project ? inProject(next.project, next.view) : PICKER) : { ...prev, ...next };
      if (r.project) save('project', r.project);
      setApiProject(r.project);
      if (location.hash !== hashOf(r)) history.replaceState(null, '', hashOf(r));
      return r;
    });
  }, []);
  // A link clicked inside the app (someone pasted one in the chat), or the hash typed by hand.
  useEffect(() => {
    const onHash = () => setRoute(parse());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return [route, update];
}
