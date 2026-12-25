import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { events } from './events/index.js';
import { readTournamentImport } from './server/imports.js';
import { fetchSeries, inRefreshWindow, readSeries, linkedSchedule } from './server/pandascore.js';
import { boardRows } from './shared/matches.js';

const encode = value => 'MB1.' + gzipSync(JSON.stringify(value)).toString('base64');
const event = {
  id: 'example-cup', title: 'Example Cup', timeZone: 'Europe/Bucharest',
  source: 'https://liquipedia.net/counterstrike/Example_Cup',
  startDate: '2027-01-01', endDate: '2027-01-03',
  guide: [{ title: 'Teams', items: [{ label: 'Team A', players: [] }] }],
  matches: [{ teams: ['A', 'B'], matchday: '2027-01-01' }],
};

const fixture = {
  id: 42, serie_id: 123, scheduled_at: '2027-01-01T09:00:00Z', status: 'finished',
  opponents: ['C', 'Team A'].map((name, id) => ({ type: 'Team', opponent: { name, id } })),
  results: [{ team_id: 1, score: 2 }, { team_id: 0, score: 1 }],
};

test('PandaScore checks venue dates and excludes canceled and unconfirmed slots', () => {
  assert.equal(inRefreshWindow(event, Date.parse('2026-12-30T21:59Z')), false);
  assert.equal(inRefreshWindow(event, Date.parse('2026-12-30T22:00Z')), true);
  assert.equal(inRefreshWindow(event, Date.parse('2027-01-04T22:00Z')), false);
  const matches = readSeries([fixture, { ...fixture, id: 43, opponents: [] },
    { ...fixture, id: 44, status: 'canceled' }], '123', event);
  assert.deepEqual(matches, [{ teams: ['C', 'Team A'], startsAt: fixture.scheduled_at, score: '1–2' }]);
  const [stage] = readSeries([{ ...fixture, number_of_games: 3, match_type: 'best_of',
    tournament: { name: 'Group Stage' } }], '123', event);
  assert.equal(stage.stage, 'Group Stage');
  assert.equal(stage.bestOf, 3);
  const [fixed] = readSeries([{ ...fixture, number_of_games: 2, match_type: 'all_games_played' }], '123', event);
  assert.equal(fixed.bestOf, undefined);
  assert.throws(() => readSeries([fixture], '124', event));
  assert.throws(() => readSeries([fixture, fixture], '123', event));
  assert.throws(() => readSeries([{ ...fixture, scheduled_at: '2026-01-01T12:00:00Z' }], '123', event));
  assert.throws(() => readSeries([], '123', event));
});

test('manual fixtures retain start time and ID, with oriented provider scores and Reddit links', () => {
  const matches = readSeries([fixture], '123', event);
  const manual = { teams: ['Team A', 'C'], startsAt: '2027-01-01T12:00:00Z', matchId: '12' };
  const schedule = linkedSchedule(event, [{ date: event.startDate, matches: [manual] }], matches);
  assert.deepEqual(schedule, [{ ...manual, score: '2–1' }]);
  const live = { teams: fixture.opponents.map(o => o.opponent.name), url: 'https://www.reddit.com/comments/live' };
  const [row] = boardRows(schedule, [live]);
  assert.equal(row.discussionUrl, live.url);
  assert.equal(row.url, undefined);
  const final = { ...live, score: '0–2', url: 'https://www.reddit.com/comments/final' };
  assert.equal(boardRows(schedule, [live, final])[0].score, '2–0');
  assert.equal(boardRows(schedule, [live, final])[0].url, final.url);
});

test('PandaScore rejects partial responses and never fetches arbitrary destinations', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([fixture], { headers: { 'x-total': 2 } }));
  await assert.rejects(fetchSeries(event, '123/other', 'fake'), /numeric/);
  await assert.rejects(fetchSeries(event, '123', ''), /configured/);
  assert.equal(mock.mock.callCount(), 0);
  await assert.rejects(fetchSeries(event, '123', 'fake'), /Incomplete/);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(new URL(url).origin, 'https://api.pandascore.co');
  assert.equal(new URL(url).searchParams.get('filter[serie_id]'), '123');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Bearer fake');
  assert.ok(!url.includes('fake'));
});

test('tournament exports reject invalid dates, untrusted links, malformed fixtures and oversized data', () => {
  assert.deepEqual(readTournamentImport(encode(event)), event);
  assert.equal(readTournamentImport(encode(event).slice(0, -8)), null);
  for (const change of [
    { id: '../test' }, { timeZone: 'Invalid/Zone' }, { startDate: '2027-02-30' },
    { endDate: '2120-01-01' }, { source: 'https://liquipedia.net.example.org/counterstrike/x' },
    { boardUrl: 'javascript:alert(1)' }, { previewMatches: [] },
    { matches: [{ teams: ['A', 'TBD'], matchday: '2027-01-01' }] },
    { guide: [{ title: 'Format', items: [{ label: 'test', url: 'javascript:alert(1)' }] }] },
    { title: 'x'.repeat(150000) },
  ]) assert.equal(readTournamentImport(encode({ ...event, ...change })), null);
});

test('a moderator can add an unbundled event, then update the same board without losing a matchday', async t => {
  const db = new Map();
  const posts = [];
  let moderator = false;
  let app;
  const context = { subredditName: 'local' };
  globalThis.mockDevvit = {
    context, getServerPort: () => 0, settings: { get: () => 'test-token' },
    createServer: server => ({ listen() { app = server; } }),
    reddit: {
      getCurrentUsername: () => 'user',
      getModerators: () => ({ all: () => moderator ? [{ username: 'user' }] : [] }),
      submitCustomPost(post) {
        post.id = 't3_test' + (posts.length || '');
        posts.push(post);
        return { id: post.id };
      },
      getPostById: id => ({ setTextFallback: ({ text }) => { posts.find(p => p.id === id).textFallback.text = text; } }),
    },
    redis: {
      get: key => db.get(key), del: key => db.delete(key),
      set: (key, value, opts) => opts?.nx && db.has(key) ? null : db.set(key, value),
      watch() {
        const pending = [];
        return {
          multi() {},
          hSet: (...args) => pending.push(() => this.hSet(...args)),
          set: (...args) => pending.push(() => this.set(...args)),
          exec: () => pending.map(write => write()),
        };
      },
      hGet: (key, field) => db.get(key)?.[field],
      hGetAll: key => db.get(key) ?? {},
      hSet: (key, fields) => db.set(key, { ...db.get(key), ...fields }),
      incrBy(key, n) { const result = (db.get(key) ?? 0) + n; db.set(key, result); return result; },
    },
  };
  const hook = registerHooks({ resolve(spec, ctx, next) {
    if (spec !== '@devvit/web/server') return next(spec, ctx);
    return { shortCircuit: true, url: 'data:text/javascript,export const {context,createServer,getServerPort,reddit,redis,settings}=globalThis.mockDevvit' };
  } });
  t.after(() => { hook.deregister(); delete globalThis.mockDevvit; });
  await import('./server/index.js');
  async function request(path, body = {}) {
    const handlers = app.router.stack.find(layer => layer.route?.path === path).route.stack;
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    for (const handler of handlers) {
      let next = false;
      await handler.handle({ body }, res, () => { next = true; });
      if (!next) break;
    }
    return res;
  }
  const submit = data => request('/internal/boards/create', { payload: encode(data) });
  assert.equal((await submit(event)).code, 403);
  moderator = true;
  const first = (await submit(event)).data;
  assert.match(first.navigateTo, /comments\/test$/);
  const choices = (await request('/internal/boards/select')).data.showForm.form.fields[0].options;
  assert.equal(choices.length, events.length + 1);
  const fixtures = JSON.stringify({ eventId: event.id, date: event.startDate,
    matches: [{ teams: ['Team A', 'C'], startsAt: '2027-01-01T12:00:00Z' }] });
  await request('/internal/matchday/save', { fixtures });
  assert.deepEqual((await submit({ ...event, location: 'Bucharest' })).data, first);
  assert.ok((await submit({ ...event, title: 'Different Cup' })).data.showToast);
  assert.equal(posts.length, 1);
  context.postData = posts[0].postData;
  const board = (await request('/api/board')).data;
  assert.equal(board.location, 'Bucharest');
  assert.deepEqual(board.matches[0].teams, ['Team A', 'C']);
  assert.match(posts[0].textFallback.text, /Bucharest/);

  await t.test('only a moderator can link the board, cron refreshes the cache, and readers never fetch', async t => {
    context.postId = 't3_test';
    const save = seriesId => request('/internal/pandascore/save', { seriesId });
    const refresh = () => request('/internal/cron/pandascore');
    t.mock.method(Date, 'now', () => Date.parse('2027-01-02T09:00:00Z'));
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([
      { ...fixture, status: 'running' },
      { ...fixture, id: 43, scheduled_at: '2027-01-02T09:00:00Z', status: 'not_started' },
    ]));
    moderator = false;
    assert.equal((await save('123')).code, 403);
    moderator = true;
    await refresh();
    assert.equal(mock.mock.callCount(), 0);
    const read = async () => (await request('/api/board')).data.matches;
    const before = await read();
    assert.match((await save('123')).data.showToast, /linked/);
    assert.equal((await read()).length, 2);
    assert.ok((await read()).some(m => m.status === 'In progress'));
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.mockImplementation(async () => Response.json([fixture]));
    await refresh();
    assert.equal((await read())[0].score, '2–1');
    assert.match(posts[0].textFallback.text, /2–1/);
    mock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
    await refresh();
    assert.equal((await read())[0].score, '2–1');
    assert.match((await save('')).data.showToast, /disconnected/);
    await refresh();
    assert.deepEqual(await read(), before);
    assert.equal(mock.mock.callCount(), 3);
  });

  await t.test('one save validates and links a series before creating the first post', async t => {
    const fields = (await request('/internal/boards/select')).data.showForm.form.fields;
    assert.equal(fields.find(f => f.name === 'seriesId').type, 'string');
    const cup = { ...event, id: 'second-cup', title: 'Second Cup' };
    const save = (seriesId, data = cup) => request('/internal/boards/create', { payload: encode(data), seriesId });
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([fixture]));
    assert.match((await save('bad')).data.showToast, /numeric/);
    assert.equal(mock.mock.callCount(), 0);
    assert.ok((await save('999')).data.showToast);
    assert.equal(db.get('tournament-boards-v1')[cup.id], undefined);
    assert.equal(posts.length, 1);

    const created = (await save(' 123 ')).data;
    assert.match(created.navigateTo, /comments\/test1$/);
    assert.match(posts[1].textFallback.text, /C vs Team A \| 1–2/);
    assert.equal(mock.mock.callCount(), 2);
    context.postId = posts[1].id;
    context.postData = posts[1].postData;
    const saved = () => request('/api/board').then(res => res.data);
    assert.equal((await saved()).matches[0].score, '1–2');
    assert.deepEqual((await save('', { ...cup, location: 'Bucharest' })).data, created);
    assert.equal((await saved()).matches[0].score, '1–2');
    assert.equal(mock.mock.callCount(), 2);
    mock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
    assert.ok((await save('456', { ...cup, location: 'Other' })).data.showToast);
    assert.equal((await saved()).location, 'Bucharest');
    assert.equal((await saved()).matches[0].score, '1–2');
    assert.equal(posts.length, 2);
  });

  await t.test('a saved event can link before pairings are known and picks them up on cron', async t => {
    t.mock.method(Date, 'now', () => Date.parse('2027-01-01T09:00:00Z'));
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([
      { ...fixture, status: 'not_started', opponents: [] },
    ]));
    const link = await request('/internal/boards/create', { tournament: [event.id], seriesId: '123' });
    assert.deepEqual(link.data, first);
    context.postId = posts[0].id;
    context.postData = posts[0].postData;
    assert.equal((await request('/api/board')).data.matches[0].score, undefined);
    mock.mock.mockImplementation(async () => Response.json([fixture]));
    await request('/internal/cron/pandascore');
    assert.equal((await request('/api/board')).data.matches[0].score, '2–1');
    assert.equal(posts.length, 2);
  });
});
