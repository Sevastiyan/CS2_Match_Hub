import './reddit-links.js';
import { tournamentDays, matchdayDate } from '../shared/dates.js';
import { context, getWebViewMode, requestExpandedMode } from '@devvit/web/client';
import { byId, updateLink } from './ui.js';
import { renderMatches, updateCountdowns } from './views/matches.js';
import { renderOverview } from './views/overview.js';
import { renderTeams } from './views/teams.js';

const message = byId('message');
const utc = byId('utc');
const hide = byId('hide');
let previous;
let schedule;
let chosenDay;
let revealDay = false;
let selectedTeam;
let previousTeams;
let rosters;

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const preview = !context && ['localhost', '127.0.0.1'].includes(location.hostname);
const viewKey = 'match-board-view-' + context?.postId;
const expand = byId('expand');
let panel = byId('matches-panel');
let expanded = Boolean(context && getWebViewMode() === 'expanded');
document.documentElement.classList.toggle('expanded', expanded);
expand.hidden = expanded;

function fitPanel() {
  byId('controls').hidden = panel.id !== 'matches-panel' || !schedule?.dates.length;
  byId('event-sources').hidden = panel.id !== 'overview-panel' || !byId('event-sources').querySelector('a:not([hidden])');
  // Inline previews show complete entries only. Omitted links must also leave the tab order.
  for (const node of panel.querySelectorAll('[data-omitted]')) node.removeAttribute('data-omitted');
  if (expanded) return;
  const bottom = panel.getBoundingClientRect().bottom;
  // Keep the live match visible on busy days without introducing an inline scroller.
  const live = panel.querySelector('tr.live');
  if (live) {
    let excess = live.getBoundingClientRect().bottom - bottom;
    for (const row of live.parentElement.rows) {
      if (row === live || excess <= 0) break;
      excess -= row.nextElementSibling.offsetTop - row.offsetTop;
      row.setAttribute('data-omitted', '');
    }
  }
  const entries = panel.querySelectorAll('tbody tr, dl:not(#lineup) > div, #lineup dd, #teams button');
  const omitted = Array.from(entries).filter(entry => entry.getBoundingClientRect().bottom > bottom);
  for (const entry of omitted) entry.setAttribute('data-omitted', '');
  for (const table of panel.querySelectorAll('table')) {
    if (!table.querySelector('tbody tr:not([data-omitted])')) table.setAttribute('data-omitted', '');
  }
  expand.textContent = panel.querySelector('[data-omitted]') ? 'View all ↗' : 'Expand ↗';
}

function draw() {
  renderMatches(schedule, expanded, chosenDay, selectDay, rosters);
  fitPanel();
  if (revealDay && schedule && panel.id === 'matches-panel') {
    const day = chosenDay ?? schedule.initial;
    const table = Array.from(panel.querySelectorAll('table')).find(t => t.dataset.day === day);
    if (table) panel.scrollTop += table.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    revealDay = false;
  }
}

function selectDay(day) {
  chosenDay = day;
  draw();
  byId('dates').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}

byId('time-mode').addEventListener('change', draw);
hide.addEventListener('change', draw);

expand.addEventListener('click', event => {
  if (!preview) {
    try {
      localStorage.setItem(viewKey, JSON.stringify({
        panel: panel.id, team: selectedTeam, day: chosenDay, utc: utc.checked, hide: hide.checked,
      }));
    } catch {
      // Some clients isolate storage between web views.
    }
    requestExpandedMode(event, 'guide');
    return;
  }
  expanded = !expanded;
  revealDay = expanded && panel.id === 'matches-panel';
  document.documentElement.classList.toggle('expanded', expanded);
  expand.textContent = 'Collapse';
  draw();
});
const panelResize = new ResizeObserver(fitPanel);
for (const section of document.querySelectorAll('[role="tabpanel"]')) {
  panelResize.observe(section);
}

function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !active;
  }
  panel = byId(selected.getAttribute('aria-controls'));
  selected.focus({ preventScroll: true });
  fitPanel();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const index = tabs.indexOf(tab);
    const targets = {
      ArrowLeft: tabs[(index + tabs.length - 1) % tabs.length],
      ArrowRight: tabs[(index + 1) % tabs.length],
      Home: tabs[0],
      End: tabs.at(-1),
    };
    if (targets[event.key]) {
      event.preventDefault();
      selectTab(targets[event.key]);
    }
  });
}

async function refresh() {
  try {
    const response = await fetch('/api/board' + location.search, { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load matches');
    const data = await response.json();
    const snapshot = JSON.stringify(data);
    if (snapshot !== previous || schedule?.today !== matchdayDate(Date.now(), data.timeZone)) {
      byId('title').textContent = data.matchday ? data.title.split(' | Daily Match Discussion | ')[0] : data.title;
      updateLink('board', data.boardUrl);
      renderOverview(data);
      const teams = data.guide?.find(group => group.title === 'Teams')?.items ?? [];
      const rosterSnapshot = JSON.stringify(teams);
      if (rosterSnapshot !== previousTeams) {
        rosters = renderTeams(teams, selectedTeam, team => {
          selectedTeam = team;
          if (team && panel.id !== 'teams-panel') selectTab(byId('teams-tab'));
          else fitPanel();
        });
        previousTeams = rosterSnapshot;
      }
      data.matches.sort((a, b) =>
        (Date.parse(a.startsAt) || Infinity) - (Date.parse(b.startsAt) || Infinity));
      schedule = tournamentDays(data);
      draw();
      previous = snapshot;
    } else {
      updateCountdowns();
    }
    message.textContent = '';
  } catch {
    message.textContent = previous ? 'Showing the last available update.' : 'Could not load matches. Retrying shortly.';
  } finally {
    fitPanel();
    setTimeout(refresh, 30_000);
  }
}

if (expanded) {
  try {
    const view = JSON.parse(localStorage.getItem(viewKey));
    const tab = tabs.find(tab => tab.getAttribute('aria-controls') === view?.panel);
    if (tab) {
      selectedTeam = view.team;
      chosenDay = view.day;
      revealDay = tab.id === 'matches-tab';
      utc.checked = view.utc === true;
      hide.checked = view.hide === true;
      selectTab(tab);
    }
  } catch {
    // Use the default tab if the inline view's preferences are unavailable.
  }
}
refresh();
