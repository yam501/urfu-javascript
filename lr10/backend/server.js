const http = require('node:http');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { fail, profile, hashPassword, matches, tokenHash } = require('./accounts');

const db = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function readBody(req) {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 16384) fail(413, 'Слишком большой запрос');
  }
  let data;
  try {
    data = JSON.parse(text || '{}');
  } catch {
    fail(400, 'Неверный JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.values(data).some(value => typeof value !== 'string')) {
    fail(400, 'Ожидается объект со строковыми полями');
  }
  return data;
}

async function register(data) {
  const { name, phone } = profile(data);
  const email = data.email?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Неверная почта');
  const hash = await hashPassword(data.password);
  const result = await db.query(
    'INSERT INTO users (email, name, phone, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [email, name, phone, hash]
  );
  if (!result.rowCount) fail(409, 'Почта уже зарегистрирована');
  return { ok: true };
}

async function confirm(data) {
  if (data.code !== '123456') fail(400, 'Неверный код');
  const result = await db.query('UPDATE users SET confirmed = true WHERE email = $1',
    [data.email?.trim().toLowerCase()]);
  if (!result.rowCount) fail(404, 'Пользователь не найден');
  return { ok: true };
}

const ttl = Number(process.env.ACCESS_TTL_SECONDS || 900);
const cookie = 'Path=/api/; HttpOnly; SameSite=Strict';

function issue(res, access, refresh) {
  res.setHeader('Set-Cookie', 'refresh=' + refresh + '; Max-Age=604800; ' + cookie);
  return { access };
}

async function login(data, res) {
  const result = await db.query('SELECT * FROM users WHERE email = $1', [data.email?.trim().toLowerCase()]);
  const user = result.rows[0];
  if (!user || !await matches(data.password, user.password_hash)) fail(401, 'Неверная почта или пароль');
  if (!user.confirmed) fail(403, 'Сначала подтверди почту');
  const access = randomBytes(32).toString('hex');
  const refresh = randomBytes(32).toString('hex');
  const session = await db.query(
    `INSERT INTO sessions (access_hash, refresh_hash, access_until, user_id)
     SELECT $1, $2, now() + $3 * interval '1 second', id
     FROM users WHERE id = $4 AND password_hash = $5 FOR UPDATE`,
    [tokenHash(access), tokenHash(refresh), ttl, user.id, user.password_hash]
  );
  if (!session.rowCount) fail(401, 'Войди заново');
  return issue(res, access, refresh);
}

async function rotate(hash, res) {
  const access = randomBytes(32).toString('hex');
  const refresh = randomBytes(32).toString('hex');
  // Старый Refresh можно обменять только один раз.
  const result = await db.query(
    `UPDATE sessions SET access_hash = $1, refresh_hash = $2,
       access_until = now() + $3 * interval '1 second', refresh_until = now() + interval '7 days'
     WHERE refresh_hash = $4 AND refresh_until > now()`,
    [tokenHash(access), tokenHash(refresh), ttl, hash]
  );
  if (!result.rowCount) fail(401, 'Сессия истекла. Войди снова.');
  return issue(res, access, refresh);
}

async function changePassword(user, data) {
  if (!await matches(data.current, user.password_hash)) fail(400, 'Неверный текущий пароль');
  if (data.next !== data.repeat) fail(400, 'Пароли не совпадают');
  if (data.next === data.current) fail(400, 'Пароль совпадает со старым');
  const newHash = await hashPassword(data.next);
  // Смена пароля и завершение других сессий выполняются одним запросом.
  const result = await db.query(
    `WITH changed AS (
       UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3 RETURNING id
     ), revoked AS (
       DELETE FROM sessions WHERE user_id IN (SELECT id FROM changed) AND id <> $4
     )
     SELECT id FROM changed`, [newHash, user.id, user.password_hash, user.session_id]
  );
  if (!result.rowCount) fail(409, 'Пароль уже изменён');
  return { ok: true };
}

async function handle(route, data, headers, res) {
  const refresh = /(?:^|;\s*)refresh=([a-f0-9]{64})(?:;|$)/.exec(headers.cookie)?.[1];
  const refreshHash = refresh ? tokenHash(refresh) : null;
  switch (route) {
    case 'GET /api/health':
      await db.query('SELECT 1');
      return { ok: true };
    case 'POST /api/register': return register(data);
    case 'POST /api/confirm': return confirm(data);
    case 'POST /api/login': return login(data, res);
    case 'POST /api/auth/refresh': return rotate(refreshHash, res);
    case 'POST /api/logout':
      await db.query('DELETE FROM sessions WHERE refresh_hash = $1', [refreshHash]);
      res.setHeader('Set-Cookie', 'refresh=; Max-Age=0; ' + cookie);
      return { ok: true };
  }

  const token = /^Bearer ([a-f0-9]{64})$/.exec(headers.authorization)?.[1];
  if (!token) fail(401, 'Нужен токен');
  const hash = tokenHash(token);
  const result = await db.query(
    `SELECT users.*, sessions.id AS session_id FROM users JOIN sessions ON users.id = sessions.user_id
     WHERE access_hash = $1 AND access_until > now()`, [hash]
  );
  const user = result.rows[0];
  if (!user) fail(401, 'Сессия недействительна');
  switch (route) {
    case 'GET /api/me':
      return { user: { name: user.name, phone: user.phone, email: user.email } };
    case 'PUT /api/me': {
      const { name, phone } = profile(data);
      await db.query('UPDATE users SET name = $1, phone = $2 WHERE id = $3', [name, phone, user.id]);
      return { user: { name, phone, email: user.email } };
    }
    case 'PUT /api/me/password': return changePassword(user, data);
    default: fail(404, 'Адрес не найден');
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const route = req.method + ' ' + req.url.split('?')[0];
    const result = await handle(route, await readBody(req), req.headers, res);
    res.statusCode = route === 'POST /api/register' ? 201 : 200;
    res.end(JSON.stringify(result));
  } catch (error) {
    if (!error.status) console.error(error);
    res.statusCode = error.status || 500;
    res.end(JSON.stringify({ error: error.status ? error.message : 'Ошибка сервера' }));
  }
});

async function start() {
  await db.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));
  server.listen(3000, '0.0.0.0');
}

start().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
  db.end();
});
