import { gunzipSync } from 'node:zlib';
import { matchdayDate, fixtureDay } from '../shared/dates.js';
import { key, pairing } from '../shared/matches.js';

const fields = new Set(['id', 'title', 'names', 'source', 'timeZone', 'guide', 'matches',
  'startDate', 'endDate', 'dates', 'location', 'country', 'countryCode', 'hltv', 'watch']);
const text = (value, max = 180) => typeof value === 'string' && value.trim().length > 0
  && value.length <= max && !/[\x00-\x1f]/.test(value);
const code = value => typeof value === 'string' && /^(?:[a-z]{2})?$/.test(value);
const person = value => text(value?.name) && (value.country === '' || text(value.country)) && code(value.code);
const people = list => Array.isArray(list) && list.length <= 100 && list.every(person);
const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
  && Number.isFinite(Date.parse(date)) && matchdayDate(Date.parse(date)) === date;

function link(value, domains) {
  if (!text(value, 2048)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port
    && domains.includes(url.hostname.replace(/^www\./, ''));
}

function validGroup(group) {
  if (!['Teams', 'Format', 'Broadcast', 'Event details'].includes(group?.title)
    || !Array.isArray(group.items) || group.items.length > 128) return false;
  return group.items.every(item => {
    if (!text(item?.label) || (item.url !== undefined && !link(item.url, ['liquipedia.net', 'hltv.org']))) return false;
    if (item.text !== undefined && !text(item.text, 4096)) return false;
    if (item.members !== undefined && !people(item.members)) return false;
    if (item.code !== undefined || item.country !== undefined) return false;
    if (group.title === 'Teams') return people(item.players) && (!item.coach || person(item.coach));
    if (group.title === 'Broadcast') return people(item.members);
    return true;
  });
}

// Form input is untrusted, even for a moderator. Bound decompression before parsing.
export function readTournamentImport(payload) {
  try {
    if (typeof payload !== 'string' || payload.length > 32768 || !/^MB1\.[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
    const compressed = Buffer.from(payload.slice(4), 'base64');
    const event = JSON.parse(gunzipSync(compressed, { maxOutputLength: 128 * 1024 }).toString('utf8'));
    if (Object.keys(event).some(field => !fields.has(field))) return null;
    if (!text(event.id, 100) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.id)
      || !text(event.title) || !text(event.timeZone, 80) || !link(event.source, ['liquipedia.net'])
      || !event.source.startsWith('https://liquipedia.net/counterstrike/')
      || !Array.isArray(event.guide) || !event.guide.every(validGroup)
      || new Set(event.guide.map(group => group.title)).size !== event.guide.length
      || !Array.isArray(event.matches) || event.matches.length > 500) return null;
    matchdayDate(0, event.timeZone);
    if (event.startDate !== undefined || event.endDate !== undefined) {
      if (!validDate(event.startDate) || !validDate(event.endDate) || event.endDate < event.startDate
        || Date.parse(event.endDate) - Date.parse(event.startDate) > 366 * 86400000) return null;
    }
    for (const field of ['dates', 'location', 'country']) {
      if (event[field] !== undefined && !text(event[field])) return null;
    }
    if (event.countryCode !== undefined && !code(event.countryCode)) return null;
    if (event.names !== undefined && (!Array.isArray(event.names) || !event.names.includes(event.title)
      || !event.names.every(name => text(name)))) return null;
    if (event.hltv && !link(event.hltv, ['hltv.org'])) return null;
    if (event.watch && !link(event.watch, ['twitch.tv', 'youtube.com', 'kick.com', 'facebook.com'])) return null;

    const days = new Map();
    for (const fixture of event.matches) {
      const date = fixtureDay(fixture, event.timeZone);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(fixture);
    }
    event.matches = [];
    for (const [date, matches] of days) {
      const snapshot = readMatchdayImport({ date, matches }, event);
      if (!snapshot) return null;
      event.matches.push(...snapshot.matches);
    }
    return event;
  } catch {
    return null;
  }
}

export function readMatchdayImport(input, event) {
  const { date, matches } = input ?? {};
  if (!validDate(date)) return null;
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
    const cleaned = { teams: teams.map(team => team.trim()) };
    if (startsAt === undefined && fixture.matchday === date) {
      cleaned.matchday = date;
    } else {
      if (typeof startsAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(startsAt)) return null;
      const start = Date.parse(startsAt);
      if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 19) !== startsAt.slice(0, 19)
        || matchdayDate(start, event.timeZone) !== date) return null;
      cleaned.startsAt = startsAt;
    }
    if (matchId !== undefined) {
      ids.add(matchId);
      cleaned.matchId = matchId;
    } else {
      const slot = (startsAt ? Date.parse(startsAt) : date) + ':' + pairing(teams);
      if (withoutId.has(slot)) return null;
      withoutId.add(slot);
    }
    fixtures.push(cleaned);
  }
  return { date, matches: fixtures };
}
