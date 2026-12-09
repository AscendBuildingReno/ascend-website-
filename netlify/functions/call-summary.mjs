// Ascend phone assistant: text Matty a summary after each call.
//
// ElevenLabs sends a signed "post-call" webhook here when the phone
// assistant finishes a call. We check the signature, pull out the details
// the assistant collected, and send Matty a short SMS through Twilio.
//
// No secrets or private numbers live in this file. Everything comes from
// Netlify environment variables:
//   ELEVENLABS_WEBHOOK_SECRET  signing secret for the ElevenLabs webhook
//   ELEVENLABS_AGENT_ID        (optional) only handle calls from this agent
//   TWILIO_ACCOUNT_SID         Twilio account SID
//   TWILIO_AUTH_TOKEN          Twilio auth token
//   SMS_TO                     Matty's mobile, e.g. +447...
//   SMS_FROM                   Twilio number (+44...) or a sender name such as AscendCalls

import crypto from "node:crypto";

const TOLERANCE_SECS = 30 * 60;
const MAX_SMS_CHARS = 600;

export function verifySignature(rawBody, header, secret, nowSecs = Date.now() / 1000) {
  if (!header || !secret) return false;
  const parts = {};
  for (const piece of header.split(",")) {
    const i = piece.indexOf("=");
    if (i > 0) parts[piece.slice(0, i).trim()] = piece.slice(i + 1).trim();
  }
  const t = Number(parts.t);
  const sig = parts.v0;
  if (!Number.isFinite(t) || !sig) return false;
  if (Math.abs(nowSecs - t) > TOLERANCE_SECS) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function field(results, key) {
  const r = results ? results[key] : undefined;
  const v = r && typeof r === "object" && "value" in r ? r.value : r;
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function isTrue(results, key) {
  return field(results, key).toLowerCase() === "true";
}

export function buildMessage(data) {
  const analysis = data?.analysis || {};
  const dc = analysis.data_collection_results || {};
  const callerId =
    data?.metadata?.phone_call?.external_number ||
    data?.conversation_initiation_client_data?.dynamic_variables?.system__caller_id ||
    "";

  const name = field(dc, "caller_name");
  const number = field(dc, "callback_number") || callerId;
  const area = field(dc, "area");
  const job = field(dc, "job_description");
  const when = field(dc, "timeframe");
  const callBack = field(dc, "best_time_to_call");
  const heard = field(dc, "how_heard");
  const type = field(dc, "call_type");

  if (type === "sales_or_spam") {
    return `Ascend call (sales/spam): ${name || "unknown"}${number ? `, ${number}` : ""}. ${job}`.slice(0, 300);
  }

  const lines = [];
  lines.push(`Ascend call: ${name || "No name"}${area ? ` (${area})` : ""}`);
  if (isTrue(dc, "urgent")) lines.push("URGENT");
  if (number) lines.push(`Tel: ${number}`);
  if (job) lines.push(`Job: ${job}`);
  if (when) lines.push(`When: ${when}`);
  if (callBack) lines.push(`Call back: ${callBack}`);
  if (heard) lines.push(`Found us: ${heard}`);
  if (isTrue(dc, "out_of_scope")) lines.push("Asked for gas/elec/plumbing (told not ours)");
  if (type === "no_message") lines.push("No message left");
  if (!job && analysis.transcript_summary) lines.push(`Summary: ${analysis.transcript_summary}`);

  let body = lines.join("\n");
  if (body.length > MAX_SMS_CHARS) body = body.slice(0, MAX_SMS_CHARS - 1) + "…";
  return body;
}

async function sendSms(body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const to = process.env.SMS_TO;
  const from = process.env.SMS_FROM;
  if (!sid || !token || !to || !from) return { skipped: true };

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Twilio ${res.status}: ${text.slice(0, 300)}`);
  }
  return { sent: true };
}

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  const ok = verifySignature(raw, req.headers.get("elevenlabs-signature"), process.env.ELEVENLABS_WEBHOOK_SECRET);
  if (!ok) return new Response("Invalid signature", { status: 401 });

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  if (event?.type !== "post_call_transcription") return new Response("Ignored", { status: 200 });

  const data = event.data || {};
  const onlyAgent = process.env.ELEVENLABS_AGENT_ID;
  if (onlyAgent && data.agent_id && data.agent_id !== onlyAgent) return new Response("Other agent", { status: 200 });

  const body = buildMessage(data);
  try {
    const result = await sendSms(body);
    if (result.skipped) {
      console.log("SMS not sent: Twilio settings missing. Conversation", data.conversation_id);
      return new Response("Received (SMS not configured)", { status: 200 });
    }
    console.log("SMS sent for conversation", data.conversation_id);
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("SMS failed for conversation", data.conversation_id, String(err));
    return new Response("SMS failed", { status: 502 });
  }
};

export const config = { path: "/api/call-summary" };
