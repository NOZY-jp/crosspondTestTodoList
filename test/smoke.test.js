'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('../server');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test('todo app smoke test with SQLite persistence', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-smoke-'));
  const dbPath = path.join(tempDir, 'todos.db');
  let server = createServer({ dbPath });

  try {
    await listen(server);
    let baseUrl = `http://127.0.0.1:${server.address().port}`;

    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    const pageHtml = await page.text();
    assert.match(pageHtml, /id="todo-form"/);
    assert.match(pageHtml, /id="todo-due" name="dueDate" type="date"/);

    const initial = await fetch(`${baseUrl}/api/todos`);
    assert.equal(initial.status, 200);
    assert.deepEqual(await initial.json(), []);

    const empty = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '   ' }),
    });
    assert.equal(empty.status, 400);

    const created = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Write smoke test' }),
    });
    assert.equal(created.status, 201);
    const first = await created.json();
    assert.equal(first.title, 'Write smoke test');
    assert.equal(first.completed, false);
    assert.equal(first.dueDate, null);

    const secondResponse = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Second task', dueDate: '2026-12-31' }),
    });
    assert.equal(secondResponse.status, 201);
    const second = await secondResponse.json();
    assert.equal(second.dueDate, '2026-12-31');

    const thirdResponse = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Third task' }),
    });
    assert.equal(thirdResponse.status, 201);
    const third = await thirdResponse.json();

    const invalidDueDate = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Bad due date', dueDate: '2026-02-30' }),
    });
    assert.equal(invalidDueDate.status, 400);

    const toggled = await fetch(`${baseUrl}/api/todos/${first.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: true }),
    });
    assert.equal(toggled.status, 200);
    assert.equal((await toggled.json()).completed, true);

    const removed = await fetch(`${baseUrl}/api/todos/${third.id}`, {
      method: 'DELETE',
    });
    assert.equal(removed.status, 204);

    await close(server);
    server = createServer({ dbPath });
    await listen(server);
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const persisted = await fetch(`${baseUrl}/api/todos`);
    assert.equal(persisted.status, 200);
    assert.deepEqual(await persisted.json(), [
      { id: first.id, title: 'Write smoke test', completed: true, dueDate: null },
      { id: second.id, title: 'Second task', completed: false, dueDate: '2026-12-31' },
    ]);
  } finally {
    if (server.listening) await close(server);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('existing database without due_date column is migrated', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-migrate-'));
  const dbPath = path.join(tempDir, 'todos.db');
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE todos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  legacy.prepare('INSERT INTO todos (title) VALUES (?)').run('Legacy task');
  legacy.close();

  const server = createServer({ dbPath });
  try {
    await listen(server);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/todos`);
    assert.equal(response.status, 200);
    const todos = await response.json();
    assert.equal(todos.length, 1);
    assert.equal(todos[0].title, 'Legacy task');
    assert.equal(todos[0].dueDate, null);
  } finally {
    if (server.listening) await close(server);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
