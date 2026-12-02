# PIXEL PARK

## ファイル構成

- `index.html` — GitHub Pagesのトップページ
- `games/1v1fps.html` — 1v1 FPSとエイム練習
- `server/serve.cjs` — ローカル開発用Node.jsサーバー
- `server/accounts.json` — サーバーのアカウントデータ

## 公開URL

- トップページ: https://kaito120428.github.io/PIXEL-PARK/
- 1v1 FPS: https://kaito120428.github.io/PIXEL-PARK/games/1v1fps.html
- エイム練習: https://kaito120428.github.io/PIXEL-PARK/games/1v1fps.html?mode=aim

## ローカルサーバー

Node.jsを使って、リポジトリのルートから起動します。

```powershell
node server/serve.cjs
```

起動後は http://localhost:3001/ を開きます。GitHub PagesではNode.jsサーバーは実行されません。
