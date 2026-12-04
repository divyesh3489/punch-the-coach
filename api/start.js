import { randomUUID } from 'node:crypto';
import { json, redis, route, tooMany } from './_lib.js';

// POST /api/start: gives a timed game a one-time ID and remembers when it began.
export const POST = route(async (request) => {
  if (await tooMany(request, 'start')) return json({ error: 'Too many games. Wait a minute.' }, 429);
  const gameId = randomUUID();
  await redis(['SET', `game:${gameId}`, Date.now(), 'EX', 1800]);
  return json({ gameId });
});
