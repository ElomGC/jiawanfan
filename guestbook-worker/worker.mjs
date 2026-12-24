const encoder = new TextEncoder();
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour12: true, hour: 'numeric', minute: '2-digit', second: '2-digit',
});

function respond(data, status, origin) {
  return Response.json(data, {
    status,
    headers: { 'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store', 'Vary': 'Origin' },
  });
}

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{Cf}\uFE0E\uFE0F]/gu, '');
}

function moderate(name, text, list) {
  const value = normalize(name + '\n' + text);
  const compact = value.replace(/[\s\p{P}\p{S}]+/gu, '');
  const matches = terms => terms.some(term => {
    if (typeof term !== 'string' || !term.trim()) throw new Error('Invalid wordlist term');
    const rule = normalize(term.trim());
    const withoutPunctuation = rule.replace(/[\s\p{P}\p{S}]+/gu, '');
    return value.includes(rule) || (withoutPunctuation.length >= 3 && compact.includes(withoutPunctuation));
  });
  if (matches(list.block)) return 'rejected';
  if (matches(list.review) || /(?:https?:|www\.|[a-z0-9-]+\.(?:com|cn|net|org|xyz|top|me)(?:\b|\/)|(?:\d[\s-]*){7,})/iu.test(value)) {
    return 'pending';
  }
  return 'published';
}

async function actorKey(secret, ip, day) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(day + '\n' + ip));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function readLimited(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    return null;
  }
}

async function validChallenge(token, ip, env) {
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip });
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Turnstile unavailable');
  const result = await response.json();
  return result.success === true && result.hostname === new URL(env.SITE_ORIGIN).hostname &&
    result.action === 'guestbook';
}

async function getMessages(url, env) {
  const before = url.searchParams.get('before') || '9007199254740991';
  if (!/^\d{1,16}$/.test(before) || !Number.isSafeInteger(Number(before))) {
    return respond({ error: '无效的分页参数。' }, 400, env.SITE_ORIGIN);
  }
  const { results } = await env.DB.prepare(
    "SELECT id, name, text, time, kind FROM messages WHERE status = 'published' AND id < ? ORDER BY id DESC LIMIT 201"
  ).bind(Number(before)).all();
  const items = results.slice(0, 200);
  return respond({
    items: items.map(row => ({ ...row, id: 'live-' + row.id, source: '本站' })),
    next: results.length > 200 ? items.at(-1).id : null,
  }, 200, env.SITE_ORIGIN);
}

async function submit(request, env) {
  const reply = (data, status) => respond(data, status, env.SITE_ORIGIN);
  if (!env.TURNSTILE_SECRET || !env.IP_KEY || !request.headers.get('CF-Connecting-IP')) {
    return reply({ error: '投稿服务暂未配置。' }, 503);
  }
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
    return reply({ error: '提交格式不正确。' }, 415);
  }
  const data = await readLimited(request);
  if (!data || typeof data.name !== 'string' || typeof data.text !== 'string' ||
      typeof data.token !== 'string' || !data.token.length || data.token.length > 2048 ||
      !['comment', 'checkin'].includes(data.kind)) {
    return reply({ error: '请填写有效的昵称和留言。' }, 400);
  }

  const rawName = data.name.trim();
  const name = rawName || '匿名';
  let text = data.text.trim();
  if (Array.from(name).length > 30 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(name) ||
      Array.from(text).length > 500 || (data.kind === 'comment' && !normalize(text).trim()) ||
      (data.kind === 'checkin' && text)) {
    return reply({ error: '昵称最多 30 字，留言须在 1–500 字之间。' }, 400);
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (!await validChallenge(data.token, ip, env)) {
    return reply({ error: '人机验证未通过，请重试。' }, 403);
  }
  const response = await fetch(new URL('/guestbook/wordlist.json', env.SITE_ORIGIN), {
    cf: { cacheEverything: true, cacheTtl: 60 }, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Wordlist unavailable');
  const list = await response.json();
  if (!Array.isArray(list.block) || !Array.isArray(list.review)) throw new Error('Invalid wordlist');
  const status = moderate(name, text, list);
  const now = new Date();
  const time = now.toISOString();
  const day = new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
  const actor = await actorKey(env.IP_KEY, ip, day);
  if (data.kind === 'checkin') text = '签到成功！签到时间：' + timeFormat.format(now).replace(/\s/g, '') + '，嘉晚饭，赢！~';
  const recent = new Date(now.getTime() - 600000).toISOString();
  const cooldown = new Date(now.getTime() - 15000).toISOString();
  const result = await env.DB.prepare(`
    INSERT OR IGNORE INTO messages (name, text, time, kind, status, actor, day)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM messages WHERE actor = ? AND time > ?) < 5
      AND NOT EXISTS (SELECT 1 FROM messages WHERE actor = ? AND time > ? AND kind = ?)
    RETURNING id
  `).bind(name, text, time, data.kind, status, actor, day, actor, recent, actor, cooldown, data.kind).first();

  if (!result) {
    const checked = data.kind === 'checkin' && await env.DB.prepare(
      "SELECT 1 FROM messages WHERE actor = ? AND day = ? AND kind = 'checkin'"
    ).bind(actor, day).first();
    return reply({ error: checked ? '今天已经签到。' : '提交过于频繁，请稍后再试。' }, 429);
  }
  if (status === 'rejected') return reply({ error: '这条内容未通过审核，请修改后再提交。' }, 422);
  return reply({
    status,
    ...(status === 'published' && { item: { id: 'live-' + result.id, name, text, time, kind: data.kind, source: '本站' } }),
  }, 201);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = env.SITE_ORIGIN;
    if (url.pathname !== '/messages') return respond({ error: '页面不存在。' }, 404, origin);
    if (request.method === 'OPTIONS' && request.headers.get('Origin') === origin) {
      return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin',
      } });
    }
    try {
      if (request.method === 'GET') return await getMessages(url, env);
      if (request.method === 'POST' && request.headers.get('Origin') === origin) return await submit(request, env);
      return respond({ error: '请求未获授权。' }, 403, origin);
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Guestbook request failed');
      return respond({ error: '留言服务暂时不可用，请稍后再试。' }, 503, origin);
    }
  },
};
