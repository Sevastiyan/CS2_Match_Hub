import { context, redis } from '@devvit/web/server';
import { findEvent, eventForPost, boardKey, matchdaysKey, scheduleFor, saveMatchday } from './storage.js';
import { fullId, postUrl, refreshFallbacks, submitBoardPost } from './posts.js';
import { readMatchdayImport } from './imports.js';
import { matchdayDate, matchesOnDay } from '../shared/dates.js';

export async function today(req, res) {
  const boardId = fullId(req.body?.targetId ?? context.postId);
  const event = await eventForPost(boardId);
  if (!event || !boardId || await redis.get(boardKey(event.id)) !== boardId) {
    return res.json({ showToast: 'Open the tournament board to create a match discussion.' });
  }
  if (!context.subredditName) return res.status(400).json({ error: 'No subreddit is available.' });

  const date = matchdayDate(Date.now(), event.timeZone);
  res.json(await createMatchday(event, boardId, date));
}

export function importForm(_req, res) {
  res.json({ showForm: {
    name: 'importMatchday',
    form: {
      title: 'Import matchday fixtures',
      acceptLabel: 'Save fixtures',
      fields: [
        { name: 'fixtures', label: 'Matchday export', type: 'paragraph', required: true,
          helpText: 'Paste the JSON from the Liquipedia matchday export. This updates the fixtures for that date.' },
        { name: 'publish', label: 'Create or open the discussion for this date', type: 'boolean', defaultValue: false },
      ],
    },
  } });
}

export async function importFixtures(req, res) {
  let input;
  try {
    input = JSON.parse(req.body?.fixtures);
  } catch {
    return res.json({ showToast: 'Paste the full JSON from the matchday export.' });
  }
  const event = await findEvent(input?.eventId);
  if (!event) return res.json({ showToast: 'The export does not match a configured tournament.' });
  const snapshot = readMatchdayImport(input, event);
  if (!snapshot) return res.json({ showToast: 'The export has invalid fixtures or dates. Run the export again.' });
  const boardId = await redis.get(boardKey(event.id));
  if (!boardId) return res.json({ showToast: 'Create the tournament board before importing its fixtures.' });
  await saveMatchday(event, snapshot);
  await refreshFallbacks(event);
  if (req.body.publish === true) {
    return res.json(await createMatchday(event, boardId, snapshot.date));
  }
  res.json({ showToast: 'Saved ' + snapshot.matches.length + ' fixtures for ' + snapshot.date + '.' });
}

async function createMatchday(event, boardId, date) {
  const posts = matchdaysKey(event.id);
  const existing = await redis.hGet(posts, date);
  if (existing) return { navigateTo: postUrl(existing) };
  if (!matchesOnDay(await scheduleFor(event), date, event.timeZone).length) {
    return { showToast: 'No fixtures are scheduled for ' + date + '.' };
  }
  const lockKey = posts + '-' + date + '-creating';
  const acquired = await redis.set(lockKey, '1', {
    nx: true, expiration: new Date(Date.now() + 60_000),
  });
  if (!acquired) return { showToast: 'The match discussion is being created.' };
  try {
    const existing = await redis.hGet(posts, date);
    if (existing) return { navigateTo: postUrl(existing) };
    const post = await submitBoardPost(event, date, postUrl(boardId));
    try {
      await post.setSuggestedCommentSort('NEW');
    } catch (error) {
      console.error('Could not set New comment sort for ' + post.id, error);
      return { navigateTo: postUrl(post.id), showToast: 'Thread created. Set the comment sort to New from the post menu.' };
    }
    return { navigateTo: postUrl(post.id) };
  } finally {
    await redis.del(lockKey);
  }
}
