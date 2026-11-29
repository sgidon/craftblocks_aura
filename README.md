# craftblocks_aura

XREAL AURA（Android XR）向けの WebXR ブロッククラフトアプリです。
[`sgidon/craftblocks_webxr`](https://github.com/sgidon/craftblocks_webxr) をベースに、Three.js + Vite + TypeScript でハンドトラッキング対応として再構築しています。

## 主な機能

- **2D オンボーディング画面**: 4 枚の操作説明スライド（左右ボタン／スワイプ対応）と「はじめる（AR）」ボタン（ブラウザ言語に応じた日本語／英語自動切替）
- **ハンドトラッキング操作（WebXR `immersive-ar`）**:
  - **右手ピンチ**: 仮ブロック（ワイヤーフレーム）の位置へブロック配置（既存ブロック面 → `hit-test` 面 → 空間グリッドのハイブリッド配置）
  - **左手ピンチ**: 赤くハイライトされたブロックを削除
  - **右手のひらを自分に向ける**: 4×4 空間固定パレットを表示し、手のひらを上下左右に動かして選択 → ピンチで確定
  - **手の甲プレビュー**: 選択中のミニブロックを右手の甲に表示
- **PC プレビューモード**: WebXR 非対応ブラウザでもマウス・キーボードで配置／削除／4×4 パレットを確認可能

## ローカル開発・ビルド確認

前提環境: **Node.js 22 推奨**

```bash
# 依存パッケージのインストール
npm install

# 開発サーバー起動
npm run dev
```

テストおよび本番ビルド（`dist/` へ出力）の確認:

```bash
# 単体テスト実行
npm test

# 型チェック + プロダクションビルド
npm run build

# ビルド成果物（dist/）をローカルで確認
npm run preview
```

## XREAL AURA 実機確認（Cloudflare Quick Tunnel）

WebXR（`immersive-ar` + ハンドトラッキング）は HTTPS 必須です。ローカル開発サーバーをそのまま XREAL AURA から HTTPS で確認したい場合は、**Cloudflare Quick Tunnel（`cloudflared`）** を利用すると、ポート転送や自己署名証明書の警告なしで一時的な公開 HTTPS URL を発行できます。

### 1. `cloudflared` のインストール（初回のみ）

```bash
mkdir -p "$HOME/.local/bin"
curl -L -o "$HOME/.local/bin/cloudflared" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x "$HOME/.local/bin/cloudflared"
```

### 2. ローカル HTTPS 証明書の準備（任意）

ローカルで直接 `https://localhost:5173/` を開きたい場合は、`certs.local/`（`.gitignore` 対象）に自己署名証明書を配置します。[vite.config.ts](vite.config.ts) は `certs.local/cert.pem` と `certs.local/key.pem` が存在する場合に自動で HTTPS を有効化します。

```bash
mkdir -p certs.local
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout certs.local/key.pem \
  -out certs.local/cert.pem \
  -days 365 \
  -subj "/CN=craftblocks-aura.local" \
  -addext "subjectAltName=DNS:localhost,DNS:*.local,IP:127.0.0.1"
```

### 3. 開発サーバーとトンネルの起動

```bash
# ターミナル 1: Vite 開発サーバー起動（allowedHosts: true 設定済み）
npm run dev

# ターミナル 2: Cloudflare Quick Tunnel 起動
# ※ ローカルが HTTPS の場合（--no-tls-verify を付与）
"$HOME/.local/bin/cloudflared" tunnel --url https://localhost:5173 --no-tls-verify

# ※ ローカルが HTTP（certs.local/ なし）の場合
# "$HOME/.local/bin/cloudflared" tunnel --url http://localhost:5173
```

起動ログに表示される `https://<random>.trycloudflare.com` に XREAL AURA の Chrome からアクセスして動作確認します。確認終了後は `Ctrl+C` でトンネルを停止してください。

## GitHub Pages 公開（XREAL AURA 実機確認）

WebXR（`immersive-ar` + ハンドトラッキング）は HTTPS 必須のため、実機テストは GitHub Pages での公開が便利です。

1. PR を `main` ブランチへマージする
2. GitHub リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択する
3. 自動デプロイ完了後、XREAL AURA の Chrome から `https://sgidon.github.io/craftblocks_aura/` にアクセスして動作確認する

## 開発フロー

1. 開発開始時に `main` から新しい作業ブランチを作成する
2. 実装・修正および動作確認を行う
3. 作業ブランチを GitHub へ Push し、Pull Request（PR）を作成する
4. GitHub 上でレビュー・確認を行い、`main` ブランチへマージする（`main` への直接 Push は行わない）

## ブランチ命名規則

`<type>/<short-description>` の形式で命名します（英小文字・ハイフン区切り `kebab-case`）。

| プレフィックス (`type`) | 用途 | 例 |
| :--- | :--- | :--- |
| `feat/` | 新機能の追加 | `feat/user-authentication` |
| `fix/` | バグ修正 | `fix/login-redirect-error` |
| `docs/` | ドキュメントの追加・更新 | `docs/branch-naming-conventions` |
| `refactor/` | リファクタリング（仕様変更なし） | `refactor/api-client` |
| `test/` | テストの追加・修正 | `test/auth-unit-tests` |
| `chore/` | ビルド設定・依存関係・雑務 | `chore/update-dependencies` |
| `hotfix/` | 緊急の不具合修正 | `hotfix/payment-crash` |

### 命名ルール
- すべて **半角英小文字** を使用し、単語の区切りには **ハイフン（`-`）** を使用する
- 変更内容が簡潔にわかる短い説明にする（目安: 2〜5 語程度）
- Issue 番号がある場合は `feat/123-user-authentication` のように番号を含めてもよい
