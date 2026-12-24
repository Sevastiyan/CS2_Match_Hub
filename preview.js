import express from 'express';
import { events } from './events/index.js';
import { boardRows, matchdayDate, matchesOnDay, matchdayTitle } from './board.js';

const app = express();
app.get('/api/board', (req, res) => {
  const [event] = events;
  const { previewMatches, ...details } = event;
  const demoFixtures = event.matches.length === 0;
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
    boardUrl: '/',
    matches: matchesOnDay(matches, date, event.timeZone),
  });
});
app.use(express.static('dist/client'));
const port = Number(process.env.BOUNTY_PREVIEW_PORT ?? 4173);
app.listen(port, '127.0.0.1', () => console.log('Local preview at http://127.0.0.1:' + port));
