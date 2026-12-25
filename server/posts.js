import { context, reddit, redis } from '@devvit/web/server';
import { boardMarkdown } from './markdown.js';
import { boardKey, matchdaysKey, fallbackKey, matchesFor } from './storage.js';
import { matchdayTitle } from '../shared/dates.js';

export const fullId = id => /^t3_[a-z0-9]+$/i.test(id) ? id :
  /^[a-z0-9]+$/i.test(id) ? 't3_' + id : null;
export const postUrl = id => 'https://www.reddit.com/comments/' + id.slice(3);

export async function submitBoardPost(event, date, boardUrl) {
  const text = boardMarkdown(event, await matchesFor(event), date, boardUrl);
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: date ? matchdayTitle(event, date) : event.title + ' | Match Discussion Board',
    entry: 'default',
    postData: date ? { eventId: event.id, matchday: date } : { eventId: event.id },
    textFallback: { text },
  });
  if (date) await redis.hSet(matchdaysKey(event.id), { [date]: post.id });
  else await redis.set(boardKey(event.id), post.id);
  await redis.set(fallbackKey(post.id), text);
  await refreshFallbacks(event);
  return post;
}

export async function refreshFallbacks(event) {
  const revisionKey = event.id + '-markdown-revision';
  let revision = await redis.incrBy(revisionKey, 1);
  // Re-read after overlapping edits so the last Reddit write uses current results.
  while (true) {
    await writeFallbacks(event);
    const latest = Number(await redis.get(revisionKey));
    if (latest === revision) break;
    revision = latest;
  }
}

async function writeFallbacks(event) {
  const [boardId, daily, matches] = await Promise.all([
    redis.get(boardKey(event.id)), redis.hGetAll(matchdaysKey(event.id)), matchesFor(event),
  ]);
  const posts = Object.entries(daily);
  if (boardId) posts.unshift([undefined, boardId]);
  for (const [date, id] of posts) {
    const url = date && boardId ? postUrl(boardId) : undefined;
    const text = boardMarkdown(event, matches, date, url);
    if (await redis.get(fallbackKey(id)) === text) continue;
    try {
      const post = await reddit.getPostById(id);
      await post.setTextFallback({ text });
      await redis.set(fallbackKey(id), text);
    } catch (error) {
      // Leave the cache invalid so the next refresh retries this post.
      await redis.del(fallbackKey(id));
      console.error('Could not update Old Reddit content for ' + id, error);
    }
  }
}
