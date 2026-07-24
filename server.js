import http from "node:http";
import { createEventHandler, verifyLineSignature } from "./bot.js";

function loadConfig(env = process.env) {
  const config = {
    openaiApiKey: env.OPENAI_API_KEY,
    lineChannelSecret: env.LINE_CHANNEL_SECRET,
    lineChannelAccessToken: env.LINE_CHANNEL_ACCESS_TOKEN,
    openaiModel: env.OPENAI_MODEL || "gpt-5-mini",
    systemPrompt:
      env.SYSTEM_PROMPT ||
      "你是此 LINE 官方帳號的客服助理。請使用繁體中文，回答清楚、友善且精簡；不知道時坦白說明，不要捏造資訊。",
    port: Number(env.PORT || 3000),
  };

  const missing = [
    ["OPENAI_API_KEY", config.openaiApiKey],
    ["LINE_CHANNEL_SECRET", config.lineChannelSecret],
    ["LINE_CHANNEL_ACCESS_TOKEN", config.lineChannelAccessToken],
  ].filter(([, value]) => !value);
  if (missing.length) throw new Error(`缺少環境變數：${missing.map(([name]) => name).join(", ")}`);
  return config;
}

const config = loadConfig();
const handleEvent = createEventHandler(config);

const server = http.createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
    return;
  }

  if (request.method !== "POST" || request.url !== "/webhook") {
    response.writeHead(404).end("Not found");
    return;
  }

  const chunks = [];
  let size = 0;
  request.on("data", (chunk) => {
    size += chunk.length;
    if (size > 1_000_000) request.destroy();
    else chunks.push(chunk);
  });
  request.on("end", async () => {
    const rawBody = Buffer.concat(chunks);
    const signature = request.headers["x-line-signature"];
    if (!verifyLineSignature(rawBody, signature, config.lineChannelSecret)) {
      response.writeHead(401).end("Invalid signature");
      return;
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      response.writeHead(400).end("Invalid JSON");
      return;
    }

    // LINE 的 Verify 請求會帶空 events；應直接回傳 200。
    await Promise.all((payload.events ?? []).map(handleEvent));
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
  });
});

server.listen(config.port, () => {
  console.log(`LINE bot listening on port ${config.port}`);
});
