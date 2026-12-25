import express from 'express';
import { readdirSync, readFileSync } from 'node:fs';
import { events as examples } from './events/index.js';
import { boardRows } from './shared/matches.js';
import { matchdayDate, matchesOnDay, matchdayTitle } from './shared/dates.js';
import { fetchSeries } from './server/pandascore.js';

const app = express();
const events = new Map(examples.map(event => [event.id, event]));
const folder = new URL('./events/', import.meta.url);
for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) {
  const event = JSON.parse(readFileSync(new URL(encodeURIComponent(file), folder), 'utf8'));
  if (file !== event.id + '.json') throw new Error('Mismatched tournament ID in ' + file);
  events.set(event.id, event);
}
const series = process.env.PANDASCORE_SERIES;
if (series) {
  const event = events.get(process.env.BOUNTY_PREVIEW_EVENT);
  if (!event || !process.env.PANDASCORE_TOKEN) throw Error('Set BOUNTY_PREVIEW_EVENT and PANDASCORE_TOKEN first.');
  async function refresh() {
    try {
      const matches = await fetchSeries(event, series, process.env.PANDASCORE_TOKEN);
      if (!matches.length) {
        console.log('Waiting for confirmed PandaScore pairings.');
        return;
      }
      events.set(event.id, { ...event, matches });
      console.log('PandaScore refreshed ' + matches.length + ' matches for ' + event.title);
    } catch {
      console.warn('PandaScore refresh failed. Keeping previous fixtures.');
    }
  }
  await refresh();
  setInterval(refresh, 600000).unref();
}
app.get('/api/board', (req, res) => {
  const event = events.get(req.query.event ?? examples[0].id);
  if (!event) return res.status(404).json({ error: 'Unknown tournament' });
  const { previewMatches = [], ...details } = event;
  const demoFixtures = event.matches.length === 0 && previewMatches.length > 0;
  const simulatedNow = demoFixtures
    ? Date.parse(previewMatches[1]?.startsAt ?? previewMatches[0]?.startsAt)
    : Date.now();
  const matches = boardRows(demoFixtures ? previewMatches : event.matches, [], simulatedNow);
  const date = req.query.daily;
  if (date === undefined) return res.json({ ...details, demoFixtures, matches });
  const time = typeof date === 'string' ? Date.parse(date + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(time) || matchdayDate(time) !== date) {
    return res.status(400).json({ error: 'Use a matchday date in YYYY-MM-DD format.' });
  }
  res.json({
    ...details,
    demoFixtures,
    title: matchdayTitle(event, date),
    matchday: date,
    boardUrl: '/?event=' + encodeURIComponent(event.id),
    matches: matchesOnDay(matches, date, event.timeZone),
  });
});
app.use(express.static('dist/client'));
const port = Number(process.env.BOUNTY_PREVIEW_PORT ?? 4173);
const server = app.listen(port, '127.0.0.1', () => {
  const url = new URL('http://127.0.0.1:' + server.address().port);
  if (process.env.BOUNTY_PREVIEW_EVENT) url.searchParams.set('event', process.env.BOUNTY_PREVIEW_EVENT);
  console.log('Local preview at ' + url);
});
