import { context, redis } from '@devvit/web/server';
import { allEvents, findEvent, eventForPost, boardKey, boardLockKey, matchesFor, saveTournament, seriesKey } from './storage.js';
import { prepareSeries } from './updates.js';
import { readTournamentImport } from './imports.js';
import { postUrl, refreshFallbacks, submitBoardPost } from './posts.js';
import { matchesOnDay, matchdayTitle } from '../shared/dates.js';

export async function upgrade(_req, res) {
  for (const event of await allEvents()) await refreshFallbacks(event);
  res.json({});
}

export async function getBoard(_req, res) {
  const event = await eventForPost(context.postId);
  if (!event) return res.status(404).json({ error: 'This post is not linked to a tournament board.' });
  const { previewMatches, ...details } = event;
  const matches = await matchesFor(event);
  const date = context.postData?.matchday;
  if (typeof date !== 'string') return res.json({ ...details, matches });
  const boardId = await redis.get(boardKey(event.id));
  res.json({
    ...details,
    title: matchdayTitle(event, date),
    matchday: date,
    boardUrl: boardId ? postUrl(boardId) : undefined,
    matches: matchesOnDay(matches, date, event.timeZone),
  });
}

export async function selectBoard(_req, res) {
  const events = await allEvents();
  res.json({ showForm: {
    name: 'selectTournament',
    form: {
      title: 'Tournament board',
      acceptLabel: 'Save and open',
      fields: [{
        name: 'tournament', label: 'Choose a saved tournament', type: 'select',
        options: events.map(event => ({ label: event.title, value: event.id })),
      }, {
        name: 'payload', label: 'Or paste a tournament export', type: 'paragraph',
        helpText: 'Paste the MB1 text from tools/exports. This creates a new board or updates the matching post.',
      }, {
        name: 'seriesId', label: 'PandaScore series ID (optional)', type: 'string',
        helpText: 'Use the whole event ID for automatic fixtures and scores every 10 minutes. Leave blank to keep the current setup.',
      }],
    },
  } });
}

export async function createBoard(req, res) {
  const selection = req.body?.tournament;
  const eventId = Array.isArray(selection) && selection.length === 1 ? selection[0] : selection;
  const payload = typeof req.body?.payload === 'string' ? req.body.payload.trim() : '';
  const event = payload ? readTournamentImport(payload) : await findEvent(eventId);
  if (payload && !event) return res.json({ showToast: 'Invalid export. Paste the entire MB1 file from tools/exports.' });
  if (payload && (Array.isArray(selection) ? selection.length : selection) && eventId !== event.id) {
    return res.json({ showToast: 'The export and selected tournament do not match.' });
  }
  if (!event) return res.json({ showToast: 'Choose one tournament.' });
  const seriesId = req.body?.seriesId ?? '';
  if (typeof seriesId !== 'string') return res.json({ showToast: 'Enter a numeric PandaScore series ID.' });
  const postKey = boardKey(event.id);
  const lockKey = boardLockKey(event.id);
  const acquired = await redis.set(lockKey, '1', {
    nx: true, expiration: new Date(Date.now() + 60_000),
  });
  if (!acquired) return res.json({ showToast: 'The board is being updated. Try again shortly.' });
  try {
    const existing = await redis.get(postKey);
    const series = seriesId.trim() ? await prepareSeries(event, seriesId.trim()) : undefined;
    if (series?.error) return res.json({ showToast: series.error });
    if (payload) {
      if (!await saveTournament(event, series)) {
        return res.json({ showToast: 'This ID belongs to a different tournament or time zone.' });
      }
    } else if (series) {
      await redis.set(seriesKey(event.id), JSON.stringify(series));
    }
    if (existing) {
      if (payload || series) await refreshFallbacks(event);
      return res.json({ navigateTo: postUrl(existing) });
    }
    const post = await submitBoardPost(event);
    res.json({ navigateTo: postUrl(post.id) });
  } finally {
    await redis.del(lockKey);
  }
}
