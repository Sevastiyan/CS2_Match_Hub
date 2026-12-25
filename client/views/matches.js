import { matchdayDate } from '../../shared/dates.js';
import { teamKey } from '../../shared/teams.js';
import { byId, element, teamLogo } from '../ui.js';

const list = byId('matches');
const utc = byId('utc');
const hide = byId('hide');

function threadLink(match, url, label) {
  const link = element('a', label);
  link.href = url;
  link.setAttribute('aria-label', match.teams.join(' vs. ') + ' · ' + label + ' thread');
  return link;
}

function teamCell(name, lost, rosters) {
  const cell = element('td', '', lost ? 'lost' : '');
  const open = rosters.get(teamKey(name));
  const team = element(open ? 'button' : 'span', '', 'team');
  if (open) {
    team.title = 'View ' + name + ' roster';
    team.setAttribute('aria-label', team.title);
    team.addEventListener('click', open);
  }
  team.append(element('span', name));
  const logo = teamLogo(name);
  if (logo) team.append(logo);
  cell.append(team);
  return cell;
}

function matchRow(match, clock, commonFormat, commonStage, rosters) {
  const row = document.createElement('tr');
  const live = match.status === 'In progress';
  if (live) row.className = 'live';
  if (match.status === 'Scheduled now') row.className = 'current';
  const [left, right] = match.teams;
  const time = match.startsAt ? clock.format(new Date(match.startsAt)) : 'TBA';
  const showScore = match.score && !hide.checked;
  const middle = element('td', '', 'middle');
  if (showScore) {
    const score = match.score.replace('–', ' : ');
    if (match.url) middle.append(threadLink(match, match.url, score));
    else middle.textContent = score;
  } else {
    middle.textContent = match.score ? 'Final' : time;
  }
  const details = [];
  if (live) details.push('Live');
  else if (showScore) details.push('Final');
  else if (match.status === 'Scheduled now' || match.status === 'Result pending') details.push(match.status);
  if (match.bestOf && !commonFormat) details.push('BO' + match.bestOf);
  if (match.stage && !commonStage) details.push(match.stage);
  if (details.length) middle.append(element('small', details.join(' · '), 'status'));
  if (match.status === 'Upcoming') {
    const countdown = element('small', '', 'countdown');
    countdown.dataset.start = match.startsAt;
    middle.append(countdown);
  }
  const threads = element('div', '', 'threads');
  if (match.discussionUrl) threads.append(threadLink(match, match.discussionUrl, 'Match'));
  if (match.score && match.url) threads.append(threadLink(match, match.url, 'Post-match'));
  if (threads.childElementCount) middle.append(threads);
  const [a, b] = showScore ? match.score.split('–').map(Number) : [];
  row.append(teamCell(left, a < b, rosters), middle, teamCell(right, b < a, rosters));
  return row;
}

export function updateCountdowns() {
  for (const label of list.querySelectorAll('.countdown')) {
    const minutes = Math.ceil((Date.parse(label.dataset.start) - Date.now()) / 60000);
    label.textContent = minutes > 0 && minutes <= 60 ? 'In ' + minutes + ' min' : '';
  }
}

const days = byId('days');
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });

function drawDays({ dates, today, groups }, active, expanded, selectDay) {
  days.hidden = expanded || dates.length < 2;
  if (days.hidden) return;
  const index = dates.indexOf(active);
  const first = Math.max(0, Math.min(index - 2, dates.length - 5));
  byId('earlier').disabled = index === 0;
  byId('later').disabled = index === dates.length - 1;
  byId('earlier').onclick = () => selectDay(dates[index - 1]);
  byId('later').onclick = () => selectDay(dates[index + 1]);
  const strip = byId('dates');
  const focused = document.activeElement.closest('#dates button')?.value;
  strip.replaceChildren(...dates.slice(first, first + 5).map(day => {
    const date = new Date(day);
    const button = element('button', day === 'TBA' ? day : String(date.getUTCDate()));
    button.value = day;
    button.setAttribute('aria-pressed', String(day === active));
    const count = groups.get(day).length;
    if (!count) button.className = 'unscheduled';
    if (day !== 'TBA') {
      if (day === active) button.textContent = shortDate.format(date);
      button.append(element('small', day === today ? 'Today' : weekday.format(date)));
      button.setAttribute('aria-label', date.toLocaleDateString('en-GB', { dateStyle: 'full', timeZone: 'UTC' })
        + ', ' + count + (count === 1 ? ' match' : ' matches'));
      if (day === today) button.setAttribute('aria-current', 'date');
    }
    button.onclick = () => selectDay(day);
    return button;
  }));
  if (focused) Array.from(strip.children).find(button => button.value === focused)?.focus();
}

export function renderMatches(schedule, expanded, chosenDay, selectDay, rosters) {
  if (!schedule) return;
  const { dates, groups, initial } = schedule;
  const active = groups.has(chosenDay) ? chosenDay : initial;
  drawDays(schedule, active, expanded, selectDay);
  const timeZone = utc.checked ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
  const label = day => day === 'TBA' ? 'Other matches' : shortDate.format(new Date(day));
  byId('single-day').hidden = dates.length !== 1;
  byId('day-label').textContent = dates.length === 1 ? label(active) : '';
  const fragment = document.createDocumentFragment();
  for (const day of expanded ? dates : [active]) {
    const fixtures = groups.get(day);
    if (!fixtures?.length) continue;
    const table = document.createElement('table');
    table.setAttribute('aria-label', label(day));
    table.dataset.day = day;
    const shared = field => fixtures.every(m => m[field] === fixtures[0][field]) && fixtures[0][field];
    const stage = shared('stage');
    const format = shared('bestOf');
    const count = fixtures.length + (fixtures.length === 1 ? ' match' : ' matches');
    const caption = element('div', '', 'summary');
    const title = [expanded && dates.length > 1 && label(day), stage, format && 'BO' + format].filter(Boolean);
    caption.append(element('span', title.join(' · ') || count));
    if (title.length) caption.append(element('span', count));
    table.createCaption().append(caption);
    const body = table.createTBody();
    for (const match of fixtures) {
      const row = matchRow(match, clock, format, stage, rosters);
      if (match.startsAt && !match.score && day !== 'TBA') {
        const local = matchdayDate(Date.parse(match.startsAt), timeZone);
        if (local !== day) row.cells[1].append(element('small', label(local)));
      }
      body.append(row);
    }
    fragment.append(table);
  }
  byId('empty').textContent = fragment.childElementCount ? '' : 'No confirmed fixtures yet.';
  list.replaceChildren(fragment);
  updateCountdowns();
}
