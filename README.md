# craftblocks_aura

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
