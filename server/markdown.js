import { matchesOnDay } from '../shared/dates.js';

function plain(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
    .replace(/[\\\[\]*_`~<>|]/g, '\\$&');
}

function link(label, url) {
  if (!url || !/^https:\/\//i.test(url)) return plain(label);
  const href = url.replace(/[()|\s]/g, char => '%' + char.charCodeAt(0).toString(16));
  return '[' + plain(label) + '](' + href + ')';
}

function member(person) {
  const code = person.code?.toUpperCase();
  const flag = /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65))
    : '';
  return [flag, plain(person.name)].filter(Boolean).join(' ');
}

function tournamentGuide(event) {
  const items = title => event.guide?.find(group => group.title === title)?.items ?? [];
  const lines = ['### Overview', ''];
  if (event.dates) lines.push('* **Dates** ' + plain(event.dates));
  if (event.location) lines.push('* **Location** ' + plain(event.location));
  for (const item of items('Event details')) {
    lines.push('* **' + plain(item.label) + '** ' + link(item.text, item.url));
  }
  const format = items('Format');
  if (format.length) lines.push('', '### Format', '');
  for (const stage of format) lines.push('* **' + plain(stage.label) + '** ' + plain(stage.text));
  const teams = items('Teams');
  if (teams.length) lines.push('', '### Teams', '', '| Team | Players | Coach |', '|:---|:---|:---|');
  for (const team of teams) {
    const [roster, coach] = (team.text ?? '').split(/(?: · )?Coach: /);
    const players = team.players?.map(member).join(' · ') || plain(roster) || 'TBA';
    const staff = team.coach ? member(team.coach) : plain(coach) || '—';
    lines.push('| ' + link(team.label, team.url) + ' | ' + players + ' | ' + staff + ' |');
  }
  return lines;
}

export function boardMarkdown(event, matches, date, boardUrl) {
  const links = [
    ['Watch stream', event.watch], ['Liquipedia', event.source], ['HLTV', event.hltv],
    ['Full tournament board', boardUrl],
  ].filter(([, url]) => url).map(([label, url]) => link(label, url));
  const lines = ['## ' + plain(event.title), '', links.join(' · '), '', '### Matches', ''];
  const rows = date ? matchesOnDay(matches, date, event.timeZone) : [...matches];
  if (rows.length) {
    lines.push('| Date (UTC) | Time (UTC) | Match | Score | Discussion |', '|:---|:---|:---|:---:|:---|');
  } else {
    lines.push('Waiting for confirmed fixtures.');
  }
  const start = match => Date.parse(match.startsAt) || Infinity;
  for (const row of rows.sort((a, b) => start(a) - start(b))) {
    const iso = Number.isFinite(start(row)) ? new Date(row.startsAt).toISOString() : '';
    const threads = [];
    if (row.discussionUrl) threads.push(link('Match', row.discussionUrl));
    if (row.score && row.url) threads.push(link('Post-match', row.url));
    const cells = [iso.slice(0, 10) || (row.matchday ? plain(row.matchday) + ' (venue)' : 'TBA'), iso.slice(11, 16) || 'TBA',
      row.teams.map(plain).join(' vs '), plain(row.score) || '—', threads.join(' · ') || '—'];
    lines.push('| ' + cells.join(' | ') + ' |');
  }
  if (!date) lines.push('', ...tournamentGuide(event));
  // Keep complete rows when a large event exceeds Reddit's post body limit.
  let text = lines.join('\n');
  if (text.length > 40000) {
    text = text.slice(0, text.lastIndexOf('\n', 39900)) + '\n\nSee tournament coverage above for the full list.';
  }
  return text;
}
