import { fixtureDay, matchdayDate } from '../shared/dates.js';
import { pairing, scheduleWithImports } from '../shared/matches.js';
import { teamKey } from '../shared/teams.js';

export const validSeries = id => typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id);

export function inRefreshWindow(event, now = Date.now()) {
  // Include the day before opening and the day after the final in venue time.
  const today = Date.parse(matchdayDate(now, event.timeZone));
  return today >= Date.parse(event.startDate) - 86400000 && today <= Date.parse(event.endDate) + 86400000;
}

function finalScore(match, opponents) {
  if (match.status !== 'finished' || !Array.isArray(match.results)) return;
  const scores = opponents.map(team => match.results.find(r => r.team_id === team.id)?.score);
  if (scores.every(n => Number.isInteger(n) && n >= 0 && n <= 9)
      && (scores[0] !== scores[1] || match.draw)) return scores.join('–');
}

export function readSeries(rows, seriesId, event) {
  const labels = event.guide.find(g => g.title === 'Teams')?.items ?? [];
  const roster = new Map(labels.map(({ label }) => [teamKey(label), label]));
  const ids = new Set();
  const matches = [];
  let waitingForTeams = false;
  for (const row of rows) {
    if (row?.serie_id !== Number(seriesId) || !Number.isSafeInteger(row.id) || ids.has(row.id)
        || !Array.isArray(row.opponents)) throw Error('Invalid or duplicate PandaScore match.');
    ids.add(row.id);
    if (row.status === 'canceled' || row.status === 'postponed') continue;
    if (!['not_started', 'running', 'finished'].includes(row.status) || row.opponents.length > 2) {
      throw Error('Unexpected PandaScore match format.');
    }
    const time = row.scheduled_at ?? row.begin_at;
    if (!time) continue;
    if (typeof time !== 'string' || !time.endsWith('Z') || !Number.isFinite(Date.parse(time))) {
      throw Error('Invalid PandaScore start time.');
    }
    const day = matchdayDate(Date.parse(time), event.timeZone);
    if (!(day >= event.startDate && day <= event.endDate)) throw Error('Check the series ID and event dates.');
    const opponents = row.opponents.map(entry => entry.type === 'Team' && entry.opponent);
    if (opponents.some(t => typeof t?.name !== 'string' || t.name.length > 100 || /[\x00-\x1f]/.test(t.name)
        || !Number.isSafeInteger(t.id))) throw Error('Invalid PandaScore team.');
    const teams = opponents.map(t => t.name.trim());
    if (teams.length < 2 || teams.some(name => !name || /^(tbd|tba|bye|to be determined|to be announced)$/i.test(name))) {
      if (row.status === 'not_started') waitingForTeams = true;
      continue;
    }
    if (teamKey(teams[0]) === teamKey(teams[1])) throw Error('Duplicate PandaScore team.');
    const match = { teams: teams.map(name => roster.get(teamKey(name)) ?? name), startsAt: time };
    if (row.match_type === 'best_of' && [1, 3, 5, 7, 9].includes(row.number_of_games)) {
      match.bestOf = row.number_of_games;
    }
    const stage = row.tournament?.name;
    if (typeof stage === 'string' && stage.trim() && stage.length <= 60 && !/[\x00-\x1f]/.test(stage)) {
      match.stage = stage.trim();
    }
    const score = finalScore(row, opponents);
    if (score) match.score = score;
    if (row.status === 'running') match.running = true;
    matches.push(match);
  }
  if (!matches.length && waitingForTeams) return [];
  if (!matches.length) throw Error('No confirmed fixtures in this series yet.');
  if (roster.size && !matches.some(m => m.teams.some(t => roster.has(teamKey(t))))) {
    throw Error('The series does not match the board roster.');
  }
  return matches.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export async function fetchSeries(event, seriesId, token) {
  if (!validSeries(seriesId)) throw Error('Enter a numeric PandaScore series ID.');
  if (!token) throw Error('PandaScore is not configured.');
  const rows = [];
  const signal = AbortSignal.timeout(12000);
  for (let page = 1; page <= 5; page++) {
    const url = new URL('https://api.pandascore.co/csgo/matches');
    url.search = new URLSearchParams({ 'filter[serie_id]': seriesId, sort: 'id', per_page: '100', page });
    const response = await fetch(url.href, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, redirect: 'error', signal,
    });
    if (!response.ok) throw Error('PandaScore HTTP ' + response.status);
    const batch = await response.json();
    const total = response.headers.get('x-total');
    if (!Array.isArray(batch) || batch.length > 100) throw Error('Invalid PandaScore page.');
    rows.push(...batch);
    if (total === null ? batch.length < 100 : rows.length === Number(total)) {
      return readSeries(rows, seriesId, event);
    }
    if (batch.length < 100) break;
  }
  throw Error('Incomplete or oversized PandaScore schedule.');
}

// A linked series replaces the base schedule. Moderator imports still own their
// entire day, including team order and match IDs. Only attach unambiguous results.
export function linkedSchedule(event, imports, matches) {
  const schedule = scheduleWithImports({ ...event, matches }, imports);
  if (!imports.length) return schedule;
  const slot = m => fixtureDay(m, event.timeZone) + ':' + pairing(m.teams);
  const bySlot = Map.groupBy(matches, slot);
  const targets = Map.groupBy(schedule, slot);
  return schedule.map(local => {
    const key = slot(local);
    const candidates = bySlot.get(key);
    if (candidates?.length !== 1 || targets.get(key).length !== 1) return local;
    const [remote] = candidates;
    if (remote === local) return local;
    const result = { ...remote, ...local };
    if (remote.score && teamKey(remote.teams[0]) !== teamKey(local.teams[0])) {
      result.score = remote.score.split('–').reverse().join('–');
    }
    return result;
  });
}
