'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'todos.db');

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS todos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      due_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  const columns = db.prepare('PRAGMA table_info(todos)').all();
  if (!columns.some((column) => column.name === 'due_date')) {
    db.exec('ALTER TABLE todos ADD COLUMN due_date TEXT');
  }
  return db;
}

function serializeTodo(row) {
  return {
    id: Number(row.id),
    title: row.title,
    completed: Boolean(row.completed),
    dueDate: row.due_date ?? null,
  };
}

function normalizeDueDate(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  const date = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== trimmed) {
    return undefined;
  }
  return trimmed;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function createServer({ dbPath = DEFAULT_DB_PATH } = {}) {
  const db = openDatabase(dbPath);
  const listTodos = db.prepare('SELECT id, title, completed, due_date FROM todos ORDER BY id');
  const getTodo = db.prepare('SELECT id, title, completed, due_date FROM todos WHERE id = ?');
  const insertTodo = db.prepare('INSERT INTO todos (title, due_date) VALUES (?, ?)');
  const updateCompleted = db.prepare('UPDATE todos SET completed = ? WHERE id = ?');
  const deleteTodo = db.prepare('DELETE FROM todos WHERE id = ?');

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && STATIC_FILES.has(url.pathname)) {
        const [fileName, contentType] = STATIC_FILES.get(url.pathname);
        const content = fs.readFileSync(path.join(PUBLIC_DIR, fileName));
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': content.length,
        });
        res.end(content);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/todos') {
        sendJson(res, 200, listTodos.all().map(serializeTodo));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/todos') {
        const body = await readJson(req);
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title) {
          sendJson(res, 400, { error: 'title is required' });
          return;
        }

        const dueDate = normalizeDueDate(body.dueDate);
        if (dueDate === undefined) {
          sendJson(res, 400, { error: 'dueDate must be a valid YYYY-MM-DD date' });
          return;
        }

        const result = insertTodo.run(title, dueDate);
        const todo = getTodo.get(Number(result.lastInsertRowid));
        sendJson(res, 201, serializeTodo(todo));
        return;
      }

      const todoMatch = url.pathname.match(/^\/api\/todos\/(\d+)$/);
      if (todoMatch && req.method === 'PATCH') {
        const id = parseId(todoMatch[1]);
        const body = await readJson(req);
        if (!id || typeof body.completed !== 'boolean') {
          sendJson(res, 400, { error: 'completed must be a boolean' });
          return;
        }

        const result = updateCompleted.run(body.completed ? 1 : 0, id);
        if (result.changes === 0) {
          sendJson(res, 404, { error: 'todo not found' });
          return;
        }

        sendJson(res, 200, serializeTodo(getTodo.get(id)));
        return;
      }

      if (todoMatch && req.method === 'DELETE') {
        const id = parseId(todoMatch[1]);
        const result = id ? deleteTodo.run(id) : { changes: 0 };
        if (result.changes === 0) {
          sendJson(res, 404, { error: 'todo not found' });
          return;
        }

        res.writeHead(204);
        res.end();
        return;
      }

      sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      const message = error.message === 'invalid JSON' ? error.message : 'internal server error';
      if (message === 'internal server error') {
        console.error(error);
      }
      if (!res.headersSent) {
        sendJson(res, message === 'invalid JSON' ? 400 : 500, { error: message });
      } else {
        res.end();
      }
    }
  });

  server.on('close', () => db.close());
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;
  const server = createServer({ dbPath });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Todo app listening on http://127.0.0.1:${port}`);
  });
}

module.exports = { createServer };
