# project-gl
PROJECT-GL - A browser-based tactical simulation RPG currently in development.

## MVPテスト用パスキー

- 画面をクリックまたはタップして認証端末を開き、8桁を入力して確定します。
- 認証成功はページ内だけで維持します。再読み込みすると再入力が必要です。
- 有効・無効は `game.js` の `PASSKEY_AUTH_ENABLED` で切り替えます。`false` ならロック状態にかかわらずタイトルから直接インターミッションに進みます。
- GitHub Pagesの公開ファイルに対するアクセス制御はホスティング側で行う必要があります。この画面のロックは静的なMVPでの簡易的な試遊用です。

### 開発者向けのロック解除

対象のPROJECT-GLページを開き、ブラウザの開発者ツールのコンソールで次を実行してからページを再読み込みします。

```javascript
localStorage.removeItem("project_gl_auth_failures");
```

同じオリジンの失敗回数だけが消去されます。ストレージが利用できない環境では失敗回数をページ内で管理するため、その場合はページの再読み込みで解除されます。
