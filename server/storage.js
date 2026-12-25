import { context, redis } from '@devvit/web/server';
import { events as bundled } from '../events/index.js';
import { boardRows, scheduleWithImports } from '../shared/matches.js';

// Key names are persistent across upgrades. Imported events override the bundled examples.
export const boardKey = eventId => eventId + '-board';
export const discussionsKey = eventId => eventId + '-discussions';
export const matchdaysKey = eventId => eventId + '-matchdays';
const fixturesKey = eventId => eventId + '-fixtures-by-day';
export const fallbackKey = postId => 'old-reddit-' + postId;
const tournamentsKey = 'tournament-boards-v1';

export async function allEvents() {
  const catalog = new Map(bundled.map(event => [event.id, event]));
  const stored = await redis.hGetAll(tournamentsKey);
  for (const [id, value] of Object.entries(stored)) catalog.set(id, JSON.parse(value));
  return [...catalog.values()];
}

export async function findEvent(id) {
  if (typeof id !== 'string' || !id) return;
  const stored = await redis.hGet(tournamentsKey, id);
  return stored ? JSON.parse(stored) : bundled.find(event => event.id === id);
}

export async function scheduleFor(event) {
  const stored = await redis.hGetAll(fixturesKey(event.id));
  return scheduleWithImports(event, Object.values(stored).map(JSON.parse));
}

export async function matchesFor(event) {
  const [stored, schedule] = await Promise.all([
    redis.hGetAll(discussionsKey(event.id)), scheduleFor(event),
  ]);
  return boardRows(schedule, Object.values(stored).map(JSON.parse));
}

export async function saveTournament(event) {
  const previous = await findEvent(event.id);
  if (previous && (previous.source !== event.source || previous.title !== event.title
    || previous.timeZone !== event.timeZone)) return false;
  if (previous && !event.matches.length) event.matches = previous.matches;
  await redis.hSet(tournamentsKey, { [event.id]: JSON.stringify(event) });
  return true;
}

export async function saveMatchday(event, snapshot) {
  await redis.hSet(fixturesKey(event.id), {
    [snapshot.date]: JSON.stringify({ ...snapshot, savedAt: Date.now() }),
  });
}

export async function eventForPost(postId) {
  const eventId = context.postData?.eventId;
  if (eventId) return findEvent(eventId);
  if (!postId) return;
  // Older boards may have no event ID in their post data.
  for (const candidate of await allEvents()) {
    if (await redis.get(boardKey(candidate.id)) === postId) return candidate;
  }
}
