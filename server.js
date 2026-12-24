import express from 'express';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import { events } from './events/index.js';
import {
  boardRows, eventFromTitle, matchdayDate, matchesOnDay, matchdayTitle,
  readDiscussion, readMatchdayImport, scheduleWithImports,
} from './board.js';

const app = express();
app.use(express.json());
const fullId = id => /^t3_[a-z0-9]+$/i.test(id) ? id :
  /^[a-z0-9]+$/i.test(id) ? 't3_' + id : null;
const boardKey = eventId => eventId + '-board';
const discussionsKey = eventId => eventId + '-discussions';
const matchdaysKey = eventId => eventId + '-matchdays';
const fixturesKey = eventId => eventId + '-fixtures-by-day';
const postUrl = id => 'https://www.reddit.com/comments/' + id.slice(3);

async function scheduleFor(event) {
  const stored = await redis.hGetAll(fixturesKey(event.id));
  return scheduleWithImports(event, Object.values(stored).map(JSON.parse));
}

async function eventForPost(postId) {
  let eventId = typeof context.postData?.eventId === 'string' ? context.postData.eventId : null;
  if (!eventId && postId) {
    for (const candidate of events) {
      if (await redis.get(boardKey(candidate.id)) === postId) {
        eventId = candidate.id;
        break;
      }
    }
  }
  return events.find(candidate => candidate.id === eventId);
}

app.get('/api/board', async (_req, res) => {
  const event = await eventForPost(context.postId);
  if (!event) return res.status(404).json({ error: 'This post is not linked to a tournament board.' });
  const [stored, schedule] = await Promise.all([
    redis.hGetAll(discussionsKey(event.id)), scheduleFor(event),
  ]);
  const { previewMatches, ...details } = event;
  const matches = boardRows(schedule, Object.values(stored).map(JSON.parse));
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
});

app.post('/internal/boards/:eventId', async (req, res) => {
  const event = events.find(candidate => candidate.id === req.params.eventId);
  if (!event) return res.status(404).json({ error: 'Unknown tournament.' });
  if (!context.subredditName) return res.status(400).json({ error: 'No subreddit is available.' });
  const postKey = boardKey(event.id);
  if (await redis.get(postKey)) return res.json({ created: false });
  const lockKey = postKey + '-creating';
  const acquired = await redis.set(lockKey, '1', {
    nx: true, expiration: new Date(Date.now() + 60_000),
  });
  if (!acquired) return res.json({});
  try {
    if (await redis.get(postKey)) return res.json({ created: false });
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: event.title + ' | Match Discussion Board',
      entry: 'default',
      postData: { eventId: event.id },
      textFallback: { text: 'Event information: [' + event.title + '](' + event.source + ').' },
    });
    await redis.set(postKey, post.id);
    res.json({ created: true });
  } finally {
    await redis.del(lockKey);
  }
});

app.post('/internal/matchday', async (req, res) => {
  const boardId = fullId(req.body?.targetId ?? context.postId);
  const event = await eventForPost(boardId);
  if (!event || !boardId || await redis.get(boardKey(event.id)) !== boardId) {
    return res.json({ showToast: 'Open the tournament board to create a match discussion.' });
  }
  if (!context.subredditName) return res.status(400).json({ error: 'No subreddit is available.' });

  const date = matchdayDate(Date.now(), event.timeZone);
  res.json(await createMatchday(event, boardId, date));
});

app.post('/internal/matchday/import', (_req, res) => {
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
});

app.post('/internal/matchday/save', async (req, res) => {
  const username = await reddit.getCurrentUsername();
  const subredditName = context.subredditName;
  if (!username || !subredditName) return res.status(403).json({ error: 'Moderator access required.' });
  const moderators = await reddit.getModerators({ subredditName, username, limit: 1 }).all();
  if (!moderators.some(mod => mod.username.toLowerCase() === username.toLowerCase())) {
    return res.status(403).json({ error: 'Moderator access required.' });
  }
  let input;
  try {
    input = JSON.parse(req.body?.fixtures);
  } catch {
    return res.json({ showToast: 'Paste the full JSON from the matchday export.' });
  }
  const event = events.find(candidate => candidate.id === input?.eventId);
  if (!event) return res.json({ showToast: 'The export does not match a configured tournament.' });
  const snapshot = readMatchdayImport(input, event);
  if (!snapshot) return res.json({ showToast: 'The export has invalid fixtures or dates. Run the export again.' });
  const boardId = await redis.get(boardKey(event.id));
  if (!boardId) return res.json({ showToast: 'Create the tournament board before importing its fixtures.' });
  await redis.hSet(fixturesKey(event.id), {
    [snapshot.date]: JSON.stringify({ ...snapshot, savedAt: Date.now() }),
  });
  if (req.body.publish === true) {
    return res.json(await createMatchday(event, boardId, snapshot.date));
  }
  res.json({ showToast: 'Saved ' + snapshot.matches.length + ' fixtures for ' + snapshot.date + '.' });
});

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
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: matchdayTitle(event, date),
      entry: 'default',
      postData: { eventId: event.id, matchday: date },
      textFallback: {
        text: 'Discuss the ' + date + ' matches below. [Full tournament schedule](' + postUrl(boardId) + ').',
      },
    });
    await redis.hSet(posts, { [date]: post.id });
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

app.post('/internal/discussion', async (req, res) => {
  const incoming = req.body?.post;
  const id = fullId(incoming?.id);
  if (!id) return res.json({});
  const event = eventFromTitle(incoming.title ?? '', events);
  if (incoming.updatedAt) {
    for (const candidate of events) await redis.hDel(discussionsKey(candidate.id), [id]);
  }
  if (!event) return res.json({});
  const post = await reddit.getPostById(id);
  if (post.removed || post.spam) return res.json({});
  const discussion = readDiscussion({
    id,
    title: post.title,
    body: post.body ?? '',
    createdAt: post.createdAt.getTime(),
    editedAt: incoming.updatedAt || undefined,
  }, event);
  if (discussion) await redis.hSet(discussionsKey(event.id), { [id]: JSON.stringify(discussion) });
  res.json({});
});

app.post('/internal/delete', async (req, res) => {
  const id = fullId(req.body?.postId);
  if (id) {
    for (const event of events) {
      if (await redis.get(boardKey(event.id)) === id) await redis.del(boardKey(event.id));
      const dates = await redis.hGetAll(matchdaysKey(event.id));
      const date = Object.keys(dates).find(date => dates[date] === id);
      if (date) await redis.hDel(matchdaysKey(event.id), [date]);
      await redis.hDel(discussionsKey(event.id), [id]);
    }
  }
  res.json({});
});

createServer(app).listen(getServerPort());
