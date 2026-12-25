import { reddit, redis } from '@devvit/web/server';
import { allEvents, boardKey, discussionsKey, fallbackKey, matchdaysKey } from './storage.js';
import { fullId, refreshFallbacks } from './posts.js';
import { eventFromTitle, readDiscussion } from '../shared/matches.js';

export async function syncDiscussion(req, res) {
  const incoming = req.body?.post;
  const id = fullId(incoming?.id);
  if (!id) return res.json({});
  const events = await allEvents();
  const event = eventFromTitle(incoming.title ?? '', events);
  if (incoming.updatedAt) {
    for (const candidate of events) {
      if (candidate !== event && await redis.hDel(discussionsKey(candidate.id), [id])) {
        await refreshFallbacks(candidate);
      }
    }
  }
  if (!event) return res.json({});
  const post = await reddit.getPostById(id);
  const discussion = post.removed || post.spam ? null : readDiscussion({
    id,
    title: post.title,
    body: post.body ?? '',
    createdAt: post.createdAt.getTime(),
    editedAt: incoming.updatedAt || undefined,
  }, event);
  if (discussion) {
    await redis.hSet(discussionsKey(event.id), { [id]: JSON.stringify(discussion) });
  } else {
    await redis.hDel(discussionsKey(event.id), [id]);
  }
  await refreshFallbacks(event);
  res.json({});
}

export async function removePost(req, res) {
  const id = fullId(req.body?.postId);
  if (id) {
    for (const event of await allEvents()) {
      const boardDeleted = await redis.get(boardKey(event.id)) === id;
      if (boardDeleted) await redis.del(boardKey(event.id));
      const dates = await redis.hGetAll(matchdaysKey(event.id));
      const date = Object.keys(dates).find(date => dates[date] === id);
      if (date) await redis.hDel(matchdaysKey(event.id), [date]);
      if (boardDeleted || date) await redis.del(fallbackKey(id));
      const removed = await redis.hDel(discussionsKey(event.id), [id]);
      if (boardDeleted || removed) await refreshFallbacks(event);
    }
  }
  res.json({});
}
