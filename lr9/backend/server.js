const http = require('node:http');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { fail, profile, hashPassword, matches, tokenHash } = require('./accounts');

const db = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://student:lr9_password@127.0.0.1:5439/lr9'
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

async function login(data) {
  const result = await db.query('SELECT * FROM users WHERE email = $1', [data.email?.trim().toLowerCase()]);
  const user = result.rows[0];
  if (!user || !await matches(data.password, user.password_hash)) fail(401, 'Неверная почта или пароль');
  if (!user.confirmed) fail(403, 'Сначала подтверди почту');
  const token = randomBytes(32).toString('hex');
  const session = await db.query(
    'INSERT INTO sessions (token_hash, user_id) SELECT $1, id FROM users WHERE id = $2 AND password_hash = $3 FOR UPDATE',
    [tokenHash(token), user.id, user.password_hash]
  );
  if (!session.rowCount) fail(401, 'Войди заново');
  return { token };
}

async function changePassword(user, data, hash) {
  if (!await matches(data.current, user.password_hash)) fail(400, 'Неверный текущий пароль');
  if (data.next !== data.repeat) fail(400, 'Пароли не совпадают');
  if (data.next === data.current) fail(400, 'Пароль совпадает со старым');
  const newHash = await hashPassword(data.next);
  // Смена пароля и завершение других сессий выполняются одним запросом.
  const result = await db.query(
    `WITH changed AS (
       UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3 RETURNING id
     ), revoked AS (
       DELETE FROM sessions WHERE user_id IN (SELECT id FROM changed) AND token_hash <> $4
     )
     SELECT id FROM changed`, [newHash, user.id, user.password_hash, hash]
  );
  if (!result.rowCount) fail(409, 'Пароль уже изменён');
  return { ok: true };
}

async function handle(route, data, authorization) {
  switch (route) {
    case 'GET /api/health':
      await db.query('SELECT 1');
      return { ok: true };
    case 'POST /api/register': return register(data);
    case 'POST /api/confirm': return confirm(data);
    case 'POST /api/login': return login(data);
  }

  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1];
  if (!token) fail(401, 'Нужен токен');
  const hash = tokenHash(token);
  const result = await db.query(
    `SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id
     WHERE token_hash = $1 AND expires_at > now()`, [hash]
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
    case 'PUT /api/me/password': return changePassword(user, data, hash);
    case 'POST /api/logout':
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash]);
      return { ok: true };
    default: fail(404, 'Адрес не найден');
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const route = req.method + ' ' + req.url.split('?')[0];
    const result = await handle(route, await readBody(req), req.headers.authorization);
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
  const port = Number(process.env.PORT || 3009);
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
}

start().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
  db.end();
});
