'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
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
    assert.match(await page.text(), /id="todo-form"/);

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

    const secondResponse = await fetch(`${baseUrl}/api/todos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Second task' }),
    });
    assert.equal(secondResponse.status, 201);
    const second = await secondResponse.json();

    const toggled = await fetch(`${baseUrl}/api/todos/${first.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: true }),
    });
    assert.equal(toggled.status, 200);
    assert.equal((await toggled.json()).completed, true);

    const removed = await fetch(`${baseUrl}/api/todos/${second.id}`, {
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
      { id: first.id, title: 'Write smoke test', completed: true },
    ]);
  } finally {
    if (server.listening) await close(server);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
