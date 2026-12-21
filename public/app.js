'use strict';

const todoForm = document.querySelector('#todo-form');
const todoInput = document.querySelector('#todo-input');
const todoDue = document.querySelector('#todo-due');
const todoList = document.querySelector('#todo-list');
const emptyMessage = document.querySelector('#empty');
const count = document.querySelector('#count');
const errorMessage = document.querySelector('#error');

let todos = [];

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function clearError() {
  errorMessage.textContent = '';
  errorMessage.hidden = true;
}

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let message = '操作に失敗しました';
    try {
      const body = await response.json();
      if (body.error) message = body.error;
    } catch {
      // Use the default message when the response is not JSON.
    }
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function render() {
  todoList.replaceChildren();
  count.textContent = `${todos.length} 件`;
  emptyMessage.hidden = todos.length !== 0;

  for (const todo of todos) {
    const item = document.createElement('li');
    item.className = 'todo-item';
    if (todo.completed) item.classList.add('is-completed');

    const label = document.createElement('label');
    label.className = 'todo-label';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = todo.completed;
    checkbox.setAttribute('aria-label', `${todo.title} を完了にする`);
    checkbox.addEventListener('change', () => toggleTodo(todo.id, checkbox.checked));

    const content = document.createElement('span');
    content.className = 'todo-content';

    const title = document.createElement('span');
    title.className = 'todo-title';
    title.textContent = todo.title;
    content.append(title);

    if (todo.dueDate) {
      const due = document.createElement('span');
      due.className = 'todo-due';
      due.textContent = `締め切り: ${todo.dueDate}`;
      content.append(due);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete-button';
    remove.textContent = '削除';
    remove.setAttribute('aria-label', `${todo.title} を削除`);
    remove.addEventListener('click', () => deleteTodo(todo.id));

    label.append(checkbox, content);
    item.append(label, remove);
    todoList.append(item);
  }
}

async function loadTodos() {
  try {
    todos = await request('/api/todos');
    render();
  } catch (error) {
    showError(error.message);
  }
}

async function toggleTodo(id, completed) {
  clearError();
  try {
    const updated = await request(`/api/todos/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed }),
    });
    todos = todos.map((todo) => (todo.id === id ? updated : todo));
    render();
  } catch (error) {
    showError(error.message);
    await loadTodos();
  }
}

async function deleteTodo(id) {
  clearError();
  try {
    await request(`/api/todos/${id}`, { method: 'DELETE' });
    todos = todos.filter((todo) => todo.id !== id);
    render();
  } catch (error) {
    showError(error.message);
    await loadTodos();
  }
}

todoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const title = todoInput.value.trim();
  if (!title) return;

  clearError();
  try {
    const todo = await request('/api/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, dueDate: todoDue.value || null }),
    });
    todos.push(todo);
    todoInput.value = '';
    todoDue.value = '';
    render();
    todoInput.focus();
  } catch (error) {
    showError(error.message);
  }
});

loadTodos();
