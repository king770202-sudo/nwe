# Codex × LINE 官方帳號自動回應機器人

這個專案把 LINE Messaging API 的文字 webhook 交給 OpenAI Responses API，並把 AI 產生的繁體中文內容回覆給使用者。Codex 是用來協助建立與維護這個程式；正式執行時，機器人連接的是 OpenAI API，而不是桌面版 Codex 本身。

## 1. 準備三組金鑰

1. 在 [LINE Developers Console](https://developers.line.biz/console/) 建立 Provider 與 Messaging API channel（或把既有 LINE 官方帳號連到 Messaging API channel）。
2. 從 **Basic settings** 複製 `Channel secret`。
3. 從 **Messaging API** 發行 `Channel access token`。
4. 在 [OpenAI API keys](https://platform.openai.com/api-keys) 建立 API key，並確認 API 帳戶已有可用額度。ChatGPT 訂閱與 API 計費是分開的。

## 2. 本機啟動

需要 Node.js 20 以上版本。

```powershell
Copy-Item .env.example .env
```

編輯 `.env` 後，把環境變數載入目前的 PowerShell（專案本身不依賴額外套件）：

```powershell
Get-Content .env | ForEach-Object {
  if ($_ -match '^(?<name>[^#=]+)=(?<value>.*)$') {
    Set-Item -Path "Env:$($Matches.name)" -Value $Matches.value
  }
}
npm start
```

測試健康狀態：`http://localhost:3000/health`。LINE 必須連到公開的 HTTPS 網址，因此本機開發可用 Cloudflare Tunnel、ngrok 等工具把 `3000` port 暫時公開。

## 3. 設定 LINE Webhook

1. 部署到任何支援 Node.js 20+、公開 HTTPS 的平台（例如 Cloud Run、Render、Railway 或 Fly.io），並設定 `.env.example` 中的環境變數；不要上傳 `.env`。
2. 在 LINE Developers Console 的 **Messaging API → Webhook URL** 填入 `https://你的網域/webhook`。
3. 按 **Verify**，成功後開啟 **Use webhook**，建議也開啟 **Webhook redelivery**。
4. 到 LINE Official Account Manager 關閉原本的自動回應訊息，避免使用者一次收到兩份回覆。
5. 加入官方帳號好友並傳送文字測試。

## 可調整項目

- `SYSTEM_PROMPT`：客服角色、品牌語氣、營業規則與回答限制。
- `OPENAI_MODEL`：預設為 `gpt-5-mini`，可依 OpenAI 帳戶可用模型與成本需求更換。
- 對話脈絡目前保存在單一程序的記憶體中；重啟或多實例部署會遺失。正式大量使用時，應改用 Redis 或資料庫保存 `previous_response_id` 與 `webhookEventId`。
- LINE reply token 原則上必須在收到 webhook 後一分鐘內使用，因此 OpenAI 請求設定為 45 秒逾時。

## 安全重點

- 程式會先用原始 request body 與 `Channel secret` 驗證 `x-line-signature`，成功後才解析 JSON。
- 金鑰只放部署平台的 Secret／環境變數，不要提交到 Git。
- 若金鑰曾外洩，請立刻在 LINE 與 OpenAI 後台撤銷並重發。
