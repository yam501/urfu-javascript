import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { rag } from './rag.js';

const page = await readFile('frontend/index.html');
createServer(async (req, res) => {
  function send(status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page);
  }
  if (req.method !== 'POST' || req.url !== '/api/ask') {
    return send(404, { error: 'Адрес не найден' });
  }

  let question;
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 8192) return send(413, { error: 'Слишком большой запрос' });
    }
    question = JSON.parse(body)?.question;
  } catch {
    return send(400, { error: 'Некорректный JSON' });
  }
  if (typeof question !== 'string' || !question.trim() || question.length > 500) {
    return send(400, { error: 'Введи вопрос длиной от 1 до 500 символов' });
  }
  try {
    send(200, await rag.invoke(question.trim()));
  } catch (error) {
    console.error(error.message);
    send(502, { error: 'Не удалось получить ответ от Ollama. Попробуй ещё раз.' });
  }
}).listen(3000, () => console.log('http://127.0.0.1:3000'));
