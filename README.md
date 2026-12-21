# crosspondTestTodoList

Vanilla JS と SQLite を使った最小構成の Todo リストです。

## 必要環境

- Node.js 22.5 以上（組み込みの `node:sqlite` を使用）

## 起動

```powershell
npm start
```

ブラウザで <http://127.0.0.1:3000> を開きます。SQLite データベースは初回起動時に `data/todos.db` へ作成されます。

## テスト

```powershell
npm test
```

## 機能

- Todo の一覧表示
- Todo の追加（締め切りは任意）
- Todo の締め切りをカレンダーピッカーで選択
- 完了・未完了の切り替え
- Todo の削除
