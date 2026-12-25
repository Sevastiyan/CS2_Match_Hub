import { context, redis, settings } from '@devvit/web/server';
import { allEvents, boardKey, boardLockKey, eventForPost, seriesKey } from './storage.js';
import { fetchSeries, inRefreshWindow, validSeries } from './pandascore.js';
import { fullId, refreshFallbacks } from './posts.js';

async function currentBoard(req) {
  const postId = fullId(req.body?.targetId ?? context.postId);
  const event = await eventForPost(postId);
  if (postId && event && await redis.get(boardKey(event.id)) === postId) return event;
}

const openBoard = { showToast: 'Open PandaScore updates on the tournament board.' };

export async function seriesForm(req, res) {
  const event = await currentBoard(req);
  if (!event) return res.json(openBoard);
  const saved = await redis.get(seriesKey(event.id));
  res.json({ showForm: {
    name: 'pandascoreSeries',
    form: {
      title: 'PandaScore updates',
      acceptLabel: 'Save',
      fields: [{
        name: 'seriesId', type: 'string', label: 'Series ID for ' + event.title,
        defaultValue: saved ? JSON.parse(saved).seriesId : '',
        helpText: 'Use the series ID for the entire event. Manual matchday imports take priority. Clear to disconnect.',
      }],
    },
  } });
}

// Validate before either moderator form writes anything or creates a post.
export async function prepareSeries(event, seriesId) {
  if (!validSeries(seriesId)) return { error: 'Enter a numeric PandaScore series ID.' };
  if (!event.startDate || !event.endDate) return { error: 'Set the event dates first.' };
  try {
    const token = await settings.get('pandascoreToken');
    if (!token) return { error: 'PandaScore is not configured. Leave the series ID blank to use manual fixtures.' };
    const matches = await fetchSeries(event, seriesId, token);
    if (!matches.length) {
      const saved = await redis.get(seriesKey(event.id));
      if (saved && JSON.parse(saved).matches.length) {
        return { error: 'No confirmed pairings yet. Kept the existing schedule.' };
      }
    }
    return { seriesId, matches };
  } catch (error) {
    // Never log fetch exceptions or headers, which may contain credentials.
    const reason = /^PandaScore HTTP \d{3}$/.test(error.message) ? error.message : 'PandaScore refresh failed';
    console.warn(reason + ' for ' + event.id);
    return { error: reason + '. Check the series ID and event dates. Nothing saved.' };
  }
}

async function update(event, seriesId, scheduled = false) {
  const key = seriesKey(event.id);
  const lock = boardLockKey(event.id);
  if (!await redis.set(lock, '1', { nx: true, expiration: new Date(Date.now() + 60000) })) {
    return 'An update is already running.';
  }
  try {
    const previous = await redis.get(key);
    if (scheduled) {
      if (!previous) return;
      seriesId = JSON.parse(previous).seriesId;
    }
    if (!seriesId) {
      await redis.del(key);
      await refreshFallbacks(event);
      return 'PandaScore disconnected. Restored the saved schedule.';
    }
    const series = await prepareSeries(event, seriesId);
    if (series.error) return series.error;
    const next = JSON.stringify(series);
    if (next !== previous) await redis.set(key, next);
    await refreshFallbacks(event);
    return series.matches.length ? 'PandaScore linked. Loaded ' + series.matches.length + ' matches.'
      : 'PandaScore linked. Waiting for confirmed pairings.';
  } finally {
    await redis.del(lock);
  }
}

export async function saveSeries(req, res) {
  const event = await currentBoard(req);
  if (!event) return res.json(openBoard);
  const seriesId = req.body?.seriesId;
  if (typeof seriesId !== 'string') {
    return res.json({ showToast: 'Use a numeric series ID or clear the field to disconnect.' });
  }
  res.json({ showToast: await update(event, seriesId.trim()) });
}

export async function refreshSeries(_req, res) {
  for (const event of await allEvents()) {
    if (!inRefreshWindow(event)) continue;
    try {
      if (await redis.get(boardKey(event.id)) && await redis.get(seriesKey(event.id))) {
        await update(event, undefined, true);
      }
    } catch {
      console.warn('Could not refresh board ' + event.id);
    }
  }
  res.json({});
}
