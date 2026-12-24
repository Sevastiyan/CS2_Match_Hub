const matchLink = /^https:\/\/(?:www\.)?hltv\.org\/matches\/(\d+)\//i;
const redditId = /^t3_([a-z0-9]+)$/i;

function key(value) {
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

function pairing(teams) {
  return teams.map(key).sort().join('|');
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
    row.url = post.url;
    if (post.score) {
      row.score = key(row.teams[0]) === key(post.teams[0]) ? post.score : post.score.split('–').reverse().join('–');
    }
  }

  return rows.map(row => {
    const start = Date.parse(row.startsAt);
    let status = 'Start time TBA';
    if (row.score) status = 'Final';
    else if (row.url) status = 'Discussion open';
    else if (start > now) status = 'Upcoming';
    else if (start && now < start + 3 * 60 * 60 * 1000) status = 'Scheduled now';
    else if (start) status = 'Result pending';
    return { ...row, status };
  });
}

export function matchdayDate(time, timeZone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(time);
  const part = type => parts.find(entry => entry.type === type).value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function matchesOnDay(matches, date, timeZone) {
  return matches.filter(match => {
    const start = Date.parse(match.startsAt);
    return Number.isFinite(start) && matchdayDate(start, timeZone) === date;
  });
}

export function matchdayTitle(event, date) {
  const label = new Intl.DateTimeFormat('en', {
    timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric',
  }).format(new Date(date + 'T00:00:00Z'));
  return event.title + ' | Daily Match Discussion | ' + label;
}

export function readMatchdayImport(input, event) {
  const { date, matches } = input;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const midnight = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || matchdayDate(midnight) !== date) return null;
  if (!Array.isArray(matches) || !matches.length || matches.length > 100) return null;
  const ids = new Set();
  const withoutId = new Set();
  const fixtures = [];
  for (const fixture of matches) {
    if (!fixture || typeof fixture !== 'object') return null;
    const { matchId, teams, startsAt } = fixture;
    if (matchId !== undefined && (typeof matchId !== 'string' || !/^\d{1,12}$/.test(matchId)
      || ids.has(matchId))) return null;
    if (!Array.isArray(teams) || teams.length !== 2 || teams.some(team =>
      typeof team !== 'string' || !team.trim() || team.length > 100 || /^(tbd|tba)$/i.test(team.trim()))) return null;
    if (key(teams[0]) === key(teams[1])) return null;
    if (typeof startsAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(startsAt)) return null;
    const start = Date.parse(startsAt);
    if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 19) !== startsAt.slice(0, 19)
      || matchdayDate(start, event.timeZone) !== date) return null;
    const cleaned = { teams: teams.map(team => team.trim()), startsAt };
    if (matchId !== undefined) {
      ids.add(matchId);
      cleaned.matchId = matchId;
    } else {
      const slot = start + ':' + pairing(teams);
      if (withoutId.has(slot)) return null;
      withoutId.add(slot);
    }
    fixtures.push(cleaned);
  }
  return { date, matches: fixtures };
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
    const start = Date.parse(match.startsAt);
    return !Number.isFinite(start) || !days.has(matchdayDate(start, event.timeZone));
  });
  return [...bundled, ...latestById.values(), ...unidentified];
}
