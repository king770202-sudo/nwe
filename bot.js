import crypto from "node:crypto";

const LINE_REPLY_URL = "https://api.line.me/v2/bot/message/reply";
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const LINE_TEXT_LIMIT = 5000;

export function verifyLineSignature(rawBody, signature, channelSecret) {
  if (!signature || !channelSecret) return false;

  const expected = crypto
    .createHmac("sha256", channelSecret)
    .update(rawBody)
    .digest("base64");

  const receivedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return (
    receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

export function sourceId(event) {
  return event.source?.userId ?? event.source?.groupId ?? event.source?.roomId ?? "anonymous";
}

export function truncateLineText(text) {
  const normalized = String(text || "抱歉，我目前無法產生回覆。").trim();
  if (normalized.length <= LINE_TEXT_LIMIT) return normalized;
  return `${normalized.slice(0, LINE_TEXT_LIMIT - 1)}…`;
}

export function extractResponseText(response) {
  if (typeof response?.output_text === "string" && response.output_text.trim()) {
    return response.output_text.trim();
  }

  const parts = response?.output
    ?.flatMap((item) => item.content ?? [])
    .filter((item) => item.type === "output_text")
    .map((item) => item.text);
  return parts?.join("\n").trim() || "抱歉，我目前無法產生回覆。";
}

export async function askOpenAI({ text, previousResponseId, config, fetchImpl = fetch }) {
  const body = {
    model: config.openaiModel,
    instructions: config.systemPrompt,
    input: text,
    max_output_tokens: 800,
  };
  if (previousResponseId) body.previous_response_id = previousResponseId;

  const response = await fetchImpl(OPENAI_RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OpenAI API ${response.status}: ${detail.slice(0, 500)}`);
  }

  const result = await response.json();
  return { id: result.id, text: truncateLineText(extractResponseText(result)) };
}

export async function replyLine({ replyToken, text, config, fetchImpl = fetch }) {
  const response = await fetchImpl(LINE_REPLY_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.lineChannelAccessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: "text", text: truncateLineText(text) }],
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`LINE API ${response.status}: ${detail.slice(0, 500)}`);
  }
}

export function createEventHandler(config, { fetchImpl = fetch, logger = console } = {}) {
  const conversations = new Map();
  const processedEvents = new Set();

  return async function handleEvent(event) {
    if (event.type !== "message" || event.message?.type !== "text" || !event.replyToken) return;
    if (event.webhookEventId && processedEvents.has(event.webhookEventId)) return;
    if (event.webhookEventId) processedEvents.add(event.webhookEventId);

    const conversationKey = sourceId(event);
    try {
      const result = await askOpenAI({
        text: event.message.text,
        previousResponseId: conversations.get(conversationKey),
        config,
        fetchImpl,
      });
      if (result.id) conversations.set(conversationKey, result.id);
      await replyLine({ replyToken: event.replyToken, text: result.text, config, fetchImpl });
    } catch (error) {
      logger.error("Failed to process LINE event", error);
      try {
        await replyLine({
          replyToken: event.replyToken,
          text: "抱歉，系統暫時忙碌中，請稍後再試。",
          config,
          fetchImpl,
        });
      } catch (replyError) {
        logger.error("Failed to send fallback reply", replyError);
      }
    }
  };
}
