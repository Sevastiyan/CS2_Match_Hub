import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { boardRows, eventFromTitle, readDiscussion, scheduleWithImports } from './shared/matches.js';
import { matchdayDate, matchesOnDay, tournamentDays } from './shared/dates.js';
import { readMatchdayImport } from './server/imports.js';
import { events } from './events/index.js';
import { boardMarkdown } from './server/markdown.js';

const bucharest = events.find(event => event.id === 'pgl-bucharest-2027');

test('navigation covers empty days and defaults to the current tournament date within bounds', () => {
  const event = { ...bucharest, matches: [] };
  const before = tournamentDays(event, Date.parse('2027-01-01'));
  assert.equal(before.dates.length, 8);
  assert.equal(before.initial, '2027-01-17');
  assert.equal(tournamentDays(event, Date.parse('2027-01-18T22:01Z')).initial, '2027-01-19');
  assert.equal(tournamentDays(event, Date.parse('2027-02-01')).initial, '2027-01-24');
});

test('navigation groups fixtures by venue date and retains undated discussions', () => {
  const matches = [{ startsAt: '2027-01-17T23:00Z' }, { teams: ['A', 'B'] }];
  const { groups, dates } = tournamentDays({ ...bucharest, matches });
  assert.deepEqual(groups.get('2027-01-18'), [matches[0]]);
  assert.equal(dates.at(-1), 'TBA');
  assert.deepEqual(groups.get('TBA'), [matches[1]]);
  assert.deepEqual(tournamentDays({ ...bucharest, matches: [], matchday: '2027-01-17' }).dates, ['2027-01-17']);
});
const title = 'Legacy vs. Spirit / PGL Bucharest 2027 - Final / Post-Match Discussion';
const body = '| Legacy | [1-2](https://www.hltv.org/matches/123/bucharest) | Spirit |';
const start = '2027-01-24T15:00:00Z';
const schedule = [{ teams: ['Spirit', 'Legacy'], startsAt: start, matchId: '123' }];

test('Old Reddit daily Markdown filters by local day and shows UTC dates, scores and threads', () => {
  const live = readDiscussion({ id: 't3_live', title: title.replace('Post-Match', 'Live'), body }, bucharest);
  const result = readDiscussion({ id: 't3_final', title, body }, bucharest);
  const early = { teams: ['A|B', 'C'], startsAt: '2027-01-23T22:30:00Z' };
  const rows = boardRows([...schedule, early, ...bucharest.previewMatches], [live, result]);
  const text = boardMarkdown(bucharest, rows, '2027-01-24', 'https://www.reddit.com/comments/board');
  assert.ok(text.includes('2027-01-23 | 22:30 | A\\|B vs C'));
  assert.ok(text.indexOf('22:30') < text.indexOf('15:00'));
  assert.ok(text.includes('Spirit vs Legacy | 2–1 | [Match](' + live.url + ') · [Post-match](' + result.url + ')'));
  assert.match(text, /Full tournament board/);
  assert.doesNotMatch(text, /MOUZ|### Teams/);
});

test('Old Reddit board includes tournament details and flagged rosters before matches are available', () => {
  const text = boardMarkdown(bucharest, []);
  assert.match(text, /Waiting for confirmed fixtures/);
  assert.match(text, /### Overview[\s\S]+### Format[\s\S]+### Teams/);
  assert.ok(text.includes('| Team | Players | Coach |'));
  assert.ok(text.includes('🇷🇺 magixx'));
  assert.doesNotMatch(text, /Spirit vs Legacy|### Broadcast/);
});

test('links a matching result and preserves score orientation', () => {
  const post = readDiscussion({ id: 't3_abc', title, body }, bucharest);
  const [row] = boardRows(schedule, [post]);
  assert.equal(row.status, 'Final');
  assert.equal(row.score, '2–1');
  assert.equal(row.url, 'https://www.reddit.com/comments/abc');
});

test('keeps the match thread available after the post-match thread arrives', () => {
  const live = readDiscussion({ id: 't3_live', title: title.replace('Post-Match', 'Live'), body: '' }, bucharest);
  const result = readDiscussion({ id: 't3_final', title, body }, bucharest);
  const [row] = boardRows(schedule, [result, live]);
  assert.equal(row.discussionUrl, live.url);
  assert.equal(row.url, result.url);
  assert.equal(row.score, '2–1');
});

test('does not treat unrelated threads or unverified score text as a result', () => {
  assert.equal(readDiscussion({ id: 't3_abc', title: title.replace('2027', '2026'), body }, bucharest), null);
  const post = readDiscussion({ id: 't3_abc', title, body: 'I think it will be 2-0' }, bucharest);
  assert.equal(post.score, undefined);
  assert.equal(boardRows(schedule, [post])[0].status, 'Discussion open');
});

test('changes schedule state as time passes without claiming the match is live', () => {
  const [upcoming] = boardRows(schedule, [], Date.parse(start) - 1000);
  const [scheduled] = boardRows(schedule, [], Date.parse(start) + 1000);
  const [pending] = boardRows(schedule, [], Date.parse(start) + 4 * 3_600_000);
  assert.equal(upcoming.status, 'Upcoming');
  assert.equal(scheduled.status, 'Scheduled now');
  assert.equal(pending.status, 'Result pending');
});

test('accepts PGL Bucharest and ignores unconfigured tournaments', () => {
  const bountyTitle = 'FaZe vs. NAVI / BLAST Bounty 2027 Season 1 / Live Discussion';
  const bucharestTitle = 'FaZe vs. NAVI / PGL Bucharest 2027 / Live Discussion';
  assert.equal(eventFromTitle(bountyTitle, events), null);
  assert.equal(eventFromTitle(bucharestTitle, events), bucharest);
  assert.equal(readDiscussion({ id: 't3_wrong', title: bountyTitle, body: '' }, bucharest), null);
});

test('matches accented event names using their plain-letter spelling', () => {
  const lodz = { id: 'pgl-lodz-2027', title: 'PGL Łódź 2027', names: ['PGL Łódź 2027'] };
  assert.equal(eventFromTitle('Team A vs Team B / PGL Lodz 2027 / Live Discussion', [lodz]), lodz);
});

test('PGL preview covers a busy opening day, a second day and an empty day', () => {
  const { groups } = tournamentDays({ ...bucharest, matches: bucharest.previewMatches });
  assert.equal(groups.get('2027-01-17').length, 8);
  assert.equal(groups.get('2027-01-18').length, 2);
  assert.equal(groups.get('2027-01-19').length, 0);
});

test('uses the tournament date at midnight and keeps only that day’s scheduled rows', () => {
  const before = { teams: ['A', 'B'], startsAt: '2027-01-23T21:59:00Z' };
  const after = { teams: ['C', 'D'], startsAt: '2027-01-23T22:00:00Z' };
  const unscheduled = { teams: ['E', 'F'] };
  const day = matchdayDate(Date.parse(after.startsAt), bucharest.timeZone);
  assert.equal(day, '2027-01-24');
  const result = readDiscussion({ id: 't3_final', title, body }, bucharest);
  const rows = boardRows([before, after, ...schedule, unscheduled], [result]);
  const daily = matchesOnDay(rows, day, bucharest.timeZone);
  assert.deepEqual(daily.map(row => row.teams), [after.teams, schedule[0].teams]);
  assert.equal(daily[1].score, '2–1');
});

test('validates a matchday export against the tournament date and requires confirmed teams', () => {
  const fixture = { ...schedule[0], startsAt: '2027-01-23T22:00:00.000Z' };
  const input = { date: '2027-01-24', matches: [fixture] };
  assert.deepEqual(readMatchdayImport(input, bucharest), input);
  assert.equal(readMatchdayImport({ ...input, date: '2027-01-23' }, bucharest), null);
  assert.equal(readMatchdayImport({ ...input, matches: [fixture, fixture] }, bucharest), null);
  assert.equal(readMatchdayImport({ ...input, matches: [{ ...fixture, teams: ['Spirit', 'TBD'] }] }, bucharest), null);
});

test('uses updated fixtures for imported dates and follows rescheduled HLTV matches', () => {
  const otherDay = { teams: ['A', 'B'], startsAt: '2027-01-22T15:00:00Z' };
  const oldSameDay = { teams: ['C', 'D'], startsAt: start };
  const event = { ...bucharest, matches: [otherDay, oldSameDay, ...schedule] };
  const moved = { ...schedule[0], startsAt: '2027-01-25T15:00:00Z' };
  assert.deepEqual(scheduleWithImports(event, [
    { date: '2027-01-24', matches: schedule, savedAt: 1 },
    { date: '2027-01-25', matches: [moved], savedAt: 2 },
  ]), [otherDay, moved]);
});

test('keeps every Liquipedia fixture and links a result without a schedule-side match ID', () => {
  const match = { teams: schedule[0].teams, startsAt: start };
  const parallel = { teams: ['A', 'B'], startsAt: start };
  const input = { date: '2027-01-24', matches: [match, parallel] };
  const imported = readMatchdayImport(input, bucharest);
  assert.deepEqual(imported, input);
  assert.equal(readMatchdayImport({ ...input, matches: [match, match] }, bucharest), null);
  const fixtures = scheduleWithImports(bucharest, [imported]);
  const result = readDiscussion({ id: 't3_result', title, body }, bucharest);
  const rows = boardRows(fixtures, [result]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].score, '2–1');
  assert.deepEqual(rows[1].teams, parallel.teams);
});

test('Masters snapshot keeps timed and date-only pairings together without inventing times', () => {
  const masters = events.find(event => event.id === 'pgl-masters-bucharest-2026');
  const date = '2026-10-24';
  const { initial, groups } = tournamentDays(masters, Date.parse('2026-11-01'));
  assert.equal(initial, date);
  assert.equal(groups.get(date).length, 8);
  const matches = matchesOnDay(masters.matches, date, masters.timeZone);
  assert.equal(matches.filter(row => row.startsAt).length, 5);
  assert.equal(new Set(matches.flatMap(row => row.teams)).size, 16);
  const input = { date, matches };
  assert.deepEqual(readMatchdayImport(input, masters), input);
  const untimed = matches.find(row => row.matchday);
  assert.equal(readMatchdayImport({ date: '2026-10-25', matches: [untimed] }, masters), null);
  assert.deepEqual(scheduleWithImports(masters, [input]), matches);
  assert.match(boardMarkdown(masters, matches, date), /2026-10-24 \(venue\) \| TBA/);
});

test('one moderator picker covers every event file and old guide links use the board', () => {
  const config = JSON.parse(readFileSync(new URL('./devvit.json', import.meta.url), 'utf8'));
  const actions = config.menu.items.filter(item => item.location === 'subreddit');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].forUserType, 'moderator');
  assert.equal(actions[0].endpoint, '/internal/boards/select');
  assert.equal(config.forms.selectTournament, '/internal/boards/create');
  const files = readdirSync(new URL('./events/examples/', import.meta.url)).filter(file => file.endsWith('.json'));
  assert.deepEqual(events.map(event => event.id + '.json').sort(), files.sort());
  assert.ok(config.menu.items.some(item => item.endpoint === '/internal/matchday'
    && item.location === 'post' && item.forUserType === 'moderator' && item.postFilter === 'currentApp'));
  assert.equal(config.post.entrypoints.guide.entry, config.post.entrypoints.default.entry);
});
