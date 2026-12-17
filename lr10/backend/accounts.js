const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function profile(data) {
  const name = data.name?.trim();
  const phone = data.phone?.trim();
  if (!name || name.length < 2) fail(400, 'Имя должно содержать минимум 2 символа');
  if (!phone || !/^\+?[\d ()-]+$/.test(phone) || !/^\d{9,15}$/.test(phone.replace(/\D/g, ''))) {
    fail(400, 'Неверный номер телефона');
  }
  return { name, phone };
}

async function hashPassword(password) {
  if (!password || password.length < 8 || !/[a-zа-яё]/i.test(password) || !/\d/.test(password)) {
    fail(400, 'В пароле нужны минимум 8 символов, буква и цифра');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return salt + ':' + hash.toString('hex');
}

async function matches(password, stored) {
  if (!password) return false;
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hash, 'hex'));
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = { fail, profile, hashPassword, matches, tokenHash };
