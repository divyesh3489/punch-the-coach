import { json, redis, route, tooMany } from './_lib.js';

const BOARD = 'board', NAMES = 'names';

// Limits that follow from the game rules in index.html. Update them if you change the weapons.
const MIN_GAME_MS = 50_000;  // 60 s game, with slack for a slow /api/start
const MAX_SCORE = 93_000;    // fastest weapon (10 pts / 0.13 s) x head 2 x combo 5 x dizzy 2 x 60 s
const MAX_HITS = 463;        // 60 s / 0.13 s
const MAX_PER_HIT = 700;     // pie 35 x 2 x 5 x 2

const isPlayer = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

function cleanName(v) {
  if (typeof v !== 'string') return '';
  const name = v.slice(0, 100).normalize('NFC').replace(/[^\p{L}\p{M}\p{N}‌‍ _.'-]/gu, '').replace(/\s+/g, ' ');
  const short = [...name.trim()].slice(0, 16).join('').trim();
  return /[\p{L}\p{N}]/u.test(short) ? short : '';
}

// Player IDs stay private: whoever knows one could post as that player.
async function leaderboard(player) {
  const me = player || '-';
  const [flat, rank, best] = await redis(
    ['ZREVRANGE', BOARD, 0, 9, 'WITHSCORES'], ['ZREVRANK', BOARD, me], ['ZSCORE', BOARD, me]);
  const ids = flat.filter((_, i) => i % 2 === 0);
  const [names] = ids.length ? await redis(['HMGET', NAMES, ...ids]) : [[]];
  return {
    top: ids.map((id, i) => ({ name: String(names[i] ?? 'Player'), score: Number(flat[i * 2 + 1]), me: id === player })),
    me: rank === null ? null : { rank: rank + 1, score: Number(best) },
  };
}

// GET /api/score?player=ID: top 10, plus this player's own rank.
export const GET = route(async (request) => {
  const player = new URL(request.url, 'http://localhost').searchParams.get('player');
  return json(await leaderboard(isPlayer(player) ? player : null));
});

// POST /api/score: saves a finished game if it is the player's best.
export const POST = route(async (request) => {
  const body = (await request.json().catch(() => null)) || {};
  const { gameId, player, score, hits } = body;
  const name = cleanName(body.name);
  if (!name) return json({ error: 'Use letters or numbers in your nickname.' }, 400);
  if (!isPlayer(player) || typeof gameId !== 'string' || !/^[0-9a-f-]{36}$/.test(gameId)) return json({ error: 'Invalid game.' }, 400);
  if (!Number.isInteger(score) || !Number.isInteger(hits) || score < 1 || hits < 1 ||
      score > MAX_SCORE || hits > MAX_HITS || score > hits * MAX_PER_HIT) return json({ error: 'That score is not possible.' }, 400);
  if (await tooMany(request, 'score')) return json({ error: 'Too many scores. Wait a minute.' }, 429);

  const [started] = await redis(['GETDEL', `game:${gameId}`]); // each game ID works once
  if (!started) return json({ error: 'This game was already saved or has expired.' }, 409);
  if (Date.now() - Number(started) < MIN_GAME_MS) return json({ error: 'That game ended too quickly.' }, 400);

  await redis(['ZADD', BOARD, 'GT', score, player], ['HSET', NAMES, player, name]); // GT keeps the best score
  return json(await leaderboard(player));
});
