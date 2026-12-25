import { fixtureDay } from './dates.js';
import { teamKey } from './teams.js';

const matchLink = /^https:\/\/(?:www\.)?hltv\.org\/matches\/(\d+)\//i;
const redditId = /^t3_([a-z0-9]+)$/i;

export function key(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function plain(cell) {
  return cell.replace(/\[([^\]]*)\]\([^)]*\)/g, (_, label) => /^[\p{L}\p{N}]/u.test(label) ? label : '')
    .replace(/[*_~]/g, '').trim();
}

export function eventFromTitle(title, events) {
  const normalizedTitle = key(title.split(/\s+\/\s+/)[1] ?? '');
  const matches = events.filter(event => (event.names ?? [event.title]).some(name => {
    const alias = key(name);
    return normalizedTitle === alias || normalizedTitle.startsWith(alias + ' ');
  }));
  return matches.length === 1 ? matches[0] : null;
}

export function readDiscussion({ id, title, body, editedAt, createdAt }, event) {
  const postId = redditId.exec(id)?.[1];
  if (!postId) return null;
  if (eventFromTitle(title, [event]) !== event) return null;
  const [pair, , ...segments] = title.split(/\s+\/\s+/);
  const type = segments.at(-1);
  const teams = pair.split(/\s+vs\.?\s+/i);
  if (teams.length !== 2 || teams.some(team => !key(team))) return null;
  const final = /^post.match discussion$/i.test(type ?? '');
  if (!final && !/^(live|match) discussion$/i.test(type ?? '')) return null;
  const discussion = { id, teams, url: 'https://www.reddit.com/comments/' + postId, updatedAt: editedAt ?? createdAt };

  for (const line of body.split('\n')) {
    const cells = line.split('|');
    for (let i = 1; i < cells.length - 1; i++) {
      const left = key(plain(cells[i - 1]));
      const right = key(plain(cells[i + 1]));
      const [home, away] = teams.map(key);
      const forward = left === home && right === away;
      if (!forward && !(left === away && right === home)) continue;
      const link = /\]\((https:\/\/[^)\s]+)\)/.exec(cells[i])?.[1];
      const matchId = link?.match(matchLink)?.[1];
      if (matchId) discussion.matchId = matchId;
      if (!final || !matchId) continue;
      const score = /^([0-3])\s*[-–]\s*([0-3])$/.exec(plain(cells[i]));
      if (!score || score[1] === score[2]) continue;
      discussion.score = (forward ? score.slice(1) : score.slice(1).reverse()).join('–');
      return discussion;
    }
  }

  return discussion;
}

export function pairing(teams) {
  return teams.map(teamKey).sort().join('|');
}

export function boardRows(schedule, discussions, now = Date.now()) {
  const rows = schedule.map(match => ({ ...match }));
  const ordered = [...discussions].sort((a, b) => Number(Boolean(a.score)) - Number(Boolean(b.score))
    || (a.updatedAt ?? 0) - (b.updatedAt ?? 0));
  for (const post of ordered) {
    const possible = rows.filter(row => pairing(row.teams) === pairing(post.teams)
      && (!row.matchId || !post.matchId || row.matchId === post.matchId));
    const exact = post.matchId && possible.find(row => row.matchId === post.matchId);
    if (!exact && possible.length > 1) continue;
    let row = exact || possible[0];
    if (!row) {
      row = { teams: post.teams, matchId: post.matchId };
      rows.push(row);
    }
    row.matchId ??= post.matchId;
    if (!post.score) row.discussionUrl = post.url;
    if (post.score) {
      row.url = post.url;
      row.score = teamKey(row.teams[0]) === teamKey(post.teams[0]) ? post.score : post.score.split('–').reverse().join('–');
    } else if (!row.score) {
      row.url = post.url;
    }
  }

  return rows.map(row => {
    const start = Date.parse(row.startsAt);
    let status = 'Start time TBA';
    if (row.score) status = 'Final';
    else if (row.running) status = 'In progress';
    else if (row.url) status = 'Discussion open';
    else if (start > now) status = 'Upcoming';
    else if (start && now < start + 3 * 60 * 60 * 1000) status = 'Scheduled now';
    else if (start) status = 'Result pending';
    return { ...row, status };
  });
}

export function scheduleWithImports(event, imports) {
  const days = new Set(imports.map(snapshot => snapshot.date));
  const latestById = new Map();
  const unidentified = [];
  for (const snapshot of [...imports].sort((a, b) => a.savedAt - b.savedAt)) {
    for (const fixture of snapshot.matches) {
      if (fixture.matchId) latestById.set(fixture.matchId, fixture);
      else unidentified.push(fixture);
    }
  }
  const bundled = event.matches.filter(match => {
    if (latestById.has(match.matchId)) return false;
    return !days.has(fixtureDay(match, event.timeZone));
  });
  return [...bundled, ...latestById.values(), ...unidentified];
}
