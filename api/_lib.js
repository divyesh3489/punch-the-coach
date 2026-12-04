// Shared helpers. Files starting with "_" are not exposed as API routes by Vercel.

// Runs several Redis commands in one request through Upstash's REST API.
export async function redis(...commands) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Redis is not connected: the REST URL and token are missing');
  const res = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis answered ${res.status}`);
  return (await res.json()).map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}

export const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

// Wraps a route so that failures are logged on Vercel but not shown to players.
export const route = (fn) => async (request) => {
  try {
    return await fn(request);
  } catch (err) {
    console.error(err);
    return json({ error: 'The leaderboard is unavailable right now.' }, 503);
  }
};

// Generous, because many phones on one mobile network can share an IP address.
const PER_MINUTE = 60;
export async function tooMany(request, action) {
  const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  const key = `limit:${action}:${ip}:${Math.floor(Date.now() / 60000)}`;
  const [count] = await redis(['INCR', key], ['EXPIRE', key, 120]);
  return count > PER_MINUTE;
}
