import './reddit-links.js';

const byId = id => document.getElementById(id);
const list = byId('matches');
const message = byId('message');
const utc = byId('utc');
const hide = byId('hide');
let previous;
let matches = [];
const logos = new Set(TEAM_LOGOS);
const flags = new Set(COUNTRY_FLAGS);
const aliases = new Map(Object.entries({
  navi: 'natusvincere', g2: 'g2esports', fut: 'futesports', spirit: 'teamspirit',
  liquid: 'teamliquid', vitality: 'teamvitality', falcons: 'teamfalcons', faze: 'fazeclan',
  nip: 'ninjasinpyjamas', mongolz: 'themongolz', aurora: 'auroragaming',
  '9z': '9zteam', imperial: 'imperialesports', lvg: 'lynnvisiongaming',
  parivision: 'pvision', betboom: 'bbteam', betboomteam: 'bbteam', '100t': '100thieves',
  bbl: 'bblesports', luminosity: 'luminositygaming', gl: 'gamerlegion',
  apogee: 'betclicapogeeesports', apogeeesports: 'betclicapogeeesports',
}));

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function threadLink(match, url, label) {
  const link = element('a', label);
  link.href = url;
  link.setAttribute('aria-label', match.teams.join(' vs. ') + ' · ' + label + ' thread');
  return link;
}

function teamLogo(name) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const file = (aliases.get(key) ?? key) + '.png';
  if (logos.has(file)) {
    const image = new Image();
    image.alt = '';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = './logos/' + file;
    return image;
  }
}

function teamCell(name, lost) {
  const cell = element('td', '', lost ? 'lost' : '');
  const team = element('span', '', 'team');
  team.append(element('span', name));
  const logo = teamLogo(name);
  if (logo) team.append(logo);
  cell.append(team);
  return cell;
}

function matchRow(match, clock) {
  const row = document.createElement('tr');
  const current = match.status === 'Scheduled now';
  if (current) row.className = 'current';
  const [left, right] = match.teams;
  const time = match.startsAt ? clock.format(new Date(match.startsAt)) : 'TBA';
  const showScore = match.score && !hide.checked;
  const middle = element('td', '', 'middle');
  if (showScore) {
    middle.append(threadLink(match, match.url, match.score));
  } else {
    middle.textContent = match.score ? 'Final' : time;
  }
  if (current) middle.append(element('small', 'Scheduled now'));
  if (match.status === 'Result pending') middle.append(element('small', 'Result pending'));
  const threads = element('div', '', 'threads');
  if (match.discussionUrl) threads.append(threadLink(match, match.discussionUrl, 'Match'));
  if (match.score) threads.append(threadLink(match, match.url, 'Post-match'));
  if (threads.childElementCount) middle.append(threads);
  const [a, b] = showScore ? match.score.split('–').map(Number) : [];
  row.append(teamCell(left, a < b), middle, teamCell(right, b < a));
  return row;
}

function draw() {
  const timeZone = utc.checked ? 'UTC' : undefined;
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone });
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
  const fragment = document.createDocumentFragment();
  let lastDay, body;
  for (const match of matches) {
    const day = match.startsAt ? date.format(new Date(match.startsAt)) : 'Other matches';
    if (lastDay !== day) {
      const table = document.createElement('table');
      table.createCaption().textContent = day;
      body = table.createTBody();
      fragment.append(table);
      lastDay = day;
    }
    body.append(matchRow(match, clock));
  }
  list.replaceChildren(fragment);
}

utc.addEventListener('change', draw);
hide.addEventListener('change', draw);

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !active;
  }
  selected.focus();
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

function updateLink(id, url) {
  const link = byId(id);
  link.hidden = !url;
  if (url) link.href = url;
  else link.removeAttribute('href');
}

let previousGuide;

function renderDetails(container, items) {
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    if (item.url) {
      const link = element('a', item.label + ' ↗');
      link.href = item.url;
      term.append(link);
    } else {
      term.textContent = item.label;
    }
    row.append(term, element('dd', item.text));
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}

function rosterMember(person) {
  const member = element('span', '', 'member');
  if (flags.has(person.code + '.png')) {
    const flag = new Image();
    flag.src = './flags/' + person.code + '.png';
    flag.alt = person.country;
    flag.title = person.country;
    member.append(flag);
  }
  member.append(element('span', person.name));
  return member;
}

function renderTeams(teams) {
  const fragment = document.createDocumentFragment();
  for (const team of teams) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    const identity = element('div', '', 'identity');
    const logo = teamLogo(team.label);
    if (logo) identity.append(logo);
    if (team.url) {
      const link = element('a', team.label);
      link.href = team.url;
      identity.append(link);
    } else {
      identity.append(team.label);
    }
    name.append(identity);
    const players = document.createElement('td');
    const coach = document.createElement('td');
    // Older event guides have a single roster string.
    const [legacyPlayers, legacyCoach] = (team.text ?? '').split(/(?: · )?Coach: /);
    if (team.players?.length) {
      const lineup = element('div', '', 'lineup');
      lineup.append(...team.players.map(rosterMember));
      players.append(lineup);
    } else {
      players.textContent = legacyPlayers || 'TBA';
    }
    coach.append(team.coach ? rosterMember(team.coach) : legacyCoach || '—');
    row.append(name, players, coach);
    fragment.append(row);
  }
  byId('teams').replaceChildren(fragment);
  byId('rosters').hidden = !teams.length;
  byId('teams-empty').hidden = teams.length > 0;
}

function updateGuide(data) {
  const groups = data.guide ?? [];
  const itemsFor = title => groups.find(group => group.title === title)?.items ?? [];
  const items = [];
  if (data.dates) items.push({ label: 'Dates', text: data.dates });
  if (data.location) items.push({ label: 'Location', text: data.location });
  items.push(...itemsFor('Event details'));
  const format = itemsFor('Format');
  const teams = itemsFor('Teams');
  const snapshot = JSON.stringify([items, format, teams]);
  if (previousGuide === snapshot) return;
  previousGuide = snapshot;
  renderDetails(byId('overview'), items);
  byId('format-label').hidden = !format.length;
  renderDetails(byId('format'), format);
  renderTeams(teams);
}

async function refresh() {
  try {
    const response = await fetch('/api/board' + location.search, { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load matches');
    const data = await response.json();
    const snapshot = JSON.stringify(data);
    if (snapshot !== previous) {
      byId('title').textContent = data.matchday ? data.title.split(' | Daily Match Discussion | ')[0] : data.title;
      const dates = data.matchday
        ? new Date(data.matchday + 'T00:00:00Z').toLocaleDateString('en-GB', {
          weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
        })
        : data.dates;
      byId('event-details').textContent = [dates, data.location].filter(Boolean).join(' · ');
      updateLink('watch', data.watch);
      updateLink('board', data.boardUrl);
      updateLink('liquipedia-source', data.source);
      updateLink('hltv-source', data.hltv);
      byId('event-sources').hidden = !data.source && !data.hltv;
      updateGuide(data);
      matches = data.matches.sort((a, b) =>
        (Date.parse(a.startsAt) || Infinity) - (Date.parse(b.startsAt) || Infinity));
      byId('controls').hidden = !matches.length;
      const sample = byId('sample');
      sample.hidden = !data.demoFixtures;
      draw();
      previous = snapshot;
    }
    message.textContent = '';
    byId('empty').textContent = data.matches.length ? '' : data.matchday
      ? 'No fixtures are scheduled for this matchday.'
      : 'Waiting for the first fixtures or match threads.';
  } catch {
    message.textContent = previous ? 'Showing the last available update.' : 'Could not load matches. Retrying shortly.';
  } finally {
    setTimeout(refresh, 30_000);
  }
}

refresh();
