/**
 * Dynamic SVG Visitor Counter (Live + Total) for GitHub Profile README
 *
 * Deployable as a zero-dependency Vercel Serverless Function.
 * Optional persistence via Upstash Redis REST API:
 *   - UPSTASH_REDIS_REST_URL
 *   - UPSTASH_REDIS_REST_TOKEN
 *
 * Query params:
 *   - type: "combined" (default) | "live" | "total"
 *   - window: live window in seconds (default: 300 = 5 minutes)
 */

const crypto = require("crypto");

// In-memory fallback for local testing / demo when Redis env vars are absent
const memoryStore = {
  total: 1240,
  live: new Map(),
};

async function upstashCommand(url, token, command) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    throw new Error(`Upstash error: ${res.status}`);
  }
  const data = await res.json();
  return data.result;
}

async function trackVisitor(visitorId, windowSeconds) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;

  if (redisUrl && redisToken) {
    try {
      const [total, zaddResult] = await Promise.all([
        upstashCommand(redisUrl, redisToken, ["INCR", "vijay_ky:total_visitors"]),
        upstashCommand(redisUrl, redisToken, ["ZADD", "vijay_ky:live_visitors", now, visitorId]),
        upstashCommand(redisUrl, redisToken, ["ZREMRANGEBYSCORE", "vijay_ky:live_visitors", 0, cutoff]),
      ]);
      const live = await upstashCommand(redisUrl, redisToken, ["ZCARD", "vijay_ky:live_visitors"]);
      return { live: Number(live) || 1, total: Number(total) || 1, isNew: Number(zaddResult) === 1 };
    } catch {
      // Fall back to in-memory if Redis is temporarily unreachable
    }
  }

  const isNew = !memoryStore.live.has(visitorId);
  memoryStore.total += 1;
  memoryStore.live.set(visitorId, now);
  for (const [id, ts] of memoryStore.live.entries()) {
    if (ts < cutoff) memoryStore.live.delete(id);
  }
  return {
    live: memoryStore.live.size,
    total: memoryStore.total,
    isNew,
  };
}

function formatNumber(num) {
  return new Intl.NumberFormat("en-US").format(num);
}

function renderCombinedSvg(live, total, isNew) {
  const liveText = `${formatNumber(live)} LIVE`;
  const totalText = `${formatNumber(total)} TOTAL`;

  const liveWidth = Math.max(88, liveText.length * 8 + 34);
  const totalWidth = Math.max(106, totalText.length * 8 + 30);
  const plusWidth = isNew ? 34 : 0;
  const gap = 8;
  const totalSvgWidth = liveWidth + gap + totalWidth + (isNew ? gap + plusWidth : 0);

  const plusPill = isNew
    ? `<g transform="translate(${liveWidth + gap + totalWidth + gap}, 0)">
    <rect x="0.5" y="0.5" width="${plusWidth - 1}" height="27" rx="6" fill="#064e3b" stroke="#10b981" stroke-width="1"/>
    <text x="${plusWidth / 2}" y="18" text-anchor="middle" fill="#34d399" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700">+1</text>
  </g>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalSvgWidth}" height="28" viewBox="0 0 ${totalSvgWidth} 28" role="img" aria-label="Live visitors: ${live}, Total visitors: ${total}">
  <defs>
    <linearGradient id="liveBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="totalBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="100%" stop-color="#6366f1"/>
    </linearGradient>
  </defs>

  <!-- Live Visitors Pill -->
  <rect x="0.5" y="0.5" width="${liveWidth - 1}" height="27" rx="6" fill="url(#liveBg)" stroke="#334155" stroke-width="1"/>
  <circle cx="15" cy="14" r="4" fill="#10b981">
    <animate attributeName="opacity" values="1;0.35;1" dur="1.8s" repeatCount="indefinite"/>
  </circle>
  <text x="26" y="18" fill="#e2e8f0" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${liveText}</text>

  <!-- Total Visitors Pill -->
  <g transform="translate(${liveWidth + gap}, 0)">
    <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="27" rx="6" fill="url(#totalBg)" stroke="#818cf8" stroke-width="1"/>
    <text x="${totalWidth / 2}" y="18" text-anchor="middle" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${totalText}</text>
  </g>
  ${plusPill}
</svg>`;
}

function renderSingleSvg(label, value, accentColor) {
  const text = `${label}: ${formatNumber(value)}`;
  const width = Math.max(120, text.length * 8 + 32);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" viewBox="0 0 ${width} 28" role="img" aria-label="${text}">
  <rect x="0.5" y="0.5" width="${width - 1}" height="27" rx="6" fill="#0f172a" stroke="${accentColor}" stroke-width="1"/>
  <text x="${width / 2}" y="18" text-anchor="middle" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${text}</text>
</svg>`;
}

module.exports = async function handler(req, res) {
  const ip =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "anonymous";
  const ua = req.headers["user-agent"] || "unknown";
  const visitorId = crypto
    .createHash("sha256")
    .update(`${ip}:${ua}`)
    .digest("hex")
    .slice(0, 16);

  const type = (req.query?.type || "combined").toLowerCase();
  const windowSeconds = Math.min(Math.max(Number(req.query?.window) || 300, 30), 3600);

  const { live, total, isNew } = await trackVisitor(visitorId, windowSeconds);

  let svg;
  if (type === "live") {
    svg = renderSingleSvg("LIVE", live, "#10b981");
  } else if (type === "total") {
    svg = renderSingleSvg("TOTAL", total, "#6366f1");
  } else {
    svg = renderCombinedSvg(live, total, isNew);
  }

  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.status(200).send(svg);
};
