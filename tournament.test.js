import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { events } from './events/index.js';
import { readTournamentImport } from './server/imports.js';

const encode = value => 'MB1.' + gzipSync(JSON.stringify(value)).toString('base64');
const event = {
  id: 'example-cup', title: 'Example Cup', timeZone: 'Europe/Bucharest',
  source: 'https://liquipedia.net/counterstrike/Example_Cup',
  startDate: '2027-01-01', endDate: '2027-01-03',
  guide: [{ title: 'Teams', items: [{ label: 'Team A', players: [] }] }],
  matches: [{ teams: ['A', 'B'], matchday: '2027-01-01' }],
};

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
    context, getServerPort: () => 0,
    createServer: server => ({ listen() { app = server; } }),
    reddit: {
      getCurrentUsername: () => 'user',
      getModerators: () => ({ all: () => moderator ? [{ username: 'user' }] : [] }),
      submitCustomPost(post) { posts.push(post); return { id: 't3_test' }; },
      getPostById: () => ({ setTextFallback: ({ text }) => { posts[0].textFallback.text = text; } }),
    },
    redis: {
      get: key => db.get(key), del: key => db.delete(key),
      set: (key, value) => db.set(key, value),
      hGet: (key, field) => db.get(key)?.[field],
      hGetAll: key => db.get(key) ?? {},
      hSet: (key, fields) => db.set(key, { ...db.get(key), ...fields }),
      incrBy(key, n) { const result = (db.get(key) ?? 0) + n; db.set(key, result); return result; },
    },
  };
  const hook = registerHooks({ resolve(spec, ctx, next) {
    if (spec !== '@devvit/web/server') return next(spec, ctx);
    return { shortCircuit: true, url: 'data:text/javascript,export const {context,createServer,getServerPort,reddit,redis}=globalThis.mockDevvit' };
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
    matches: [{ teams: ['A', 'C'], startsAt: '2027-01-01T12:00:00Z' }] });
  await request('/internal/matchday/save', { fixtures });
  assert.deepEqual((await submit({ ...event, location: 'Bucharest' })).data, first);
  assert.ok((await submit({ ...event, title: 'Different Cup' })).data.showToast);
  assert.equal(posts.length, 1);
  context.postData = posts[0].postData;
  const board = (await request('/api/board')).data;
  assert.equal(board.location, 'Bucharest');
  assert.deepEqual(board.matches[0].teams, ['A', 'C']);
  assert.match(posts[0].textFallback.text, /Bucharest/);
});
