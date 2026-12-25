import { matchdayDate } from '../../shared/dates.js';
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

const days = byId('days');
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });

function drawDays({ dates, today }, active, expanded, selectDay) {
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
    if (day !== 'TBA') {
      if (day === active) button.textContent = shortDate.format(date);
      button.append(element('small', day === today ? 'Today' : weekday.format(date)));
      button.setAttribute('aria-label', date.toLocaleDateString('en-GB', { dateStyle: 'full', timeZone: 'UTC' }));
      if (day === today) button.setAttribute('aria-current', 'date');
    }
    button.onclick = () => selectDay(day);
    return button;
  }));
  if (focused) Array.from(strip.children).find(button => button.value === focused)?.focus();
}

export function renderMatches(schedule, expanded, chosenDay, selectDay) {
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
    if (expanded && dates.length > 1) table.createCaption().textContent = label(day);
    const body = table.createTBody();
    for (const match of fixtures) {
      const row = matchRow(match, clock);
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
}
