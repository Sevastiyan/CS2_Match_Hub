import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  boardRows, eventFromTitle, matchdayDate, matchesOnDay, readDiscussion,
  readMatchdayImport, scheduleWithImports,
} from './board.js';
import { events } from './events/index.js';

const bucharest = events.find(event => event.id === 'pgl-bucharest-2027');
const title = 'Legacy vs. Spirit / PGL Bucharest 2027 - Final / Post-Match Discussion';
const body = '| Legacy | [1-2](https://www.hltv.org/matches/123/bucharest) | Spirit |';
const start = '2027-01-24T15:00:00Z';
const schedule = [{ teams: ['Spirit', 'Legacy'], startsAt: start, matchId: '123' }];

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

test('PGL preview fixtures stay on the first day', () => {
  assert.equal(bucharest.previewMatches.length, 3);
  assert.ok(bucharest.previewMatches.every(match => match.startsAt.startsWith('2027-01-17')));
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

test('PGL Bucharest is the only configured board and old guide links use the board', () => {
  const config = JSON.parse(readFileSync(new URL('./devvit.json', import.meta.url), 'utf8'));
  const endpoints = config.menu.items.filter(item => item.location === 'subreddit').map(item => item.endpoint);
  assert.deepEqual(events.map(event => event.id), ['pgl-bucharest-2027']);
  assert.deepEqual(endpoints, ['/internal/boards/pgl-bucharest-2027']);
  assert.ok(config.menu.items.some(item => item.endpoint === '/internal/matchday'
    && item.location === 'post' && item.forUserType === 'moderator' && item.postFilter === 'currentApp'));
  assert.equal(config.post.entrypoints.guide.entry, config.post.entrypoints.default.entry);
});
