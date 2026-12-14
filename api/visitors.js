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

async function trackVisitor(visitorId, windowSeconds, country) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;
  const todayKey = `vijay_ky:daily:${new Date().toISOString().slice(0, 10)}`;

  if (redisUrl && redisToken) {
    try {
      const [total, today, zaddResult] = await Promise.all([
        upstashCommand(redisUrl, redisToken, ["INCR", "vijay_ky:total_visitors"]),
        upstashCommand(redisUrl, redisToken, ["INCR", todayKey]),
        upstashCommand(redisUrl, redisToken, ["ZADD", "vijay_ky:live_visitors", now, visitorId]),
        upstashCommand(redisUrl, redisToken, ["ZREMRANGEBYSCORE", "vijay_ky:live_visitors", 0, cutoff]),
      ]);
      const live = Number(await upstashCommand(redisUrl, redisToken, ["ZCARD", "vijay_ky:live_visitors"])) || 1;
      const peakRaw = await upstashCommand(redisUrl, redisToken, ["GET", "vijay_ky:peak_live"]);
      const peak = Math.max(Number(peakRaw) || 0, live);
      if (peak > (Number(peakRaw) || 0)) {
        await upstashCommand(redisUrl, redisToken, ["SET", "vijay_ky:peak_live", peak]);
      }
      return {
        live,
        total: Number(total) || 1,
        today: Number(today) || 1,
        peak,
        isNew: Number(zaddResult) === 1,
        country,
      };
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
  const live = memoryStore.live.size;
  return {
    live,
    total: memoryStore.total,
    today: live,
    peak: live,
    isNew,
    country,
  };
}

function formatNumber(num) {
  return new Intl.NumberFormat("en-US").format(num);
}

function renderCombinedSvg(live, total, today, peak, isNew, country) {
  const liveText = `${formatNumber(live)} LIVE`;
  const todayText = `${formatNumber(today)} TODAY`;
  const totalText = `${formatNumber(total)} TOTAL`;
  const peakText = `PEAK ${formatNumber(peak)}`;

  const liveWidth = Math.max(88, liveText.length * 8 + 34);
  const todayWidth = Math.max(102, todayText.length * 8 + 28);
  const totalWidth = Math.max(106, totalText.length * 8 + 30);
  const peakWidth = Math.max(92, peakText.length * 8 + 26);
  const countryWidth = country ? 44 : 0;
  const plusWidth = isNew ? 34 : 0;
  const gap = 8;

  let x = liveWidth + gap;
  const todayX = x; x += todayWidth + gap;
  const totalX = x; x += totalWidth + gap;
  const peakX = x; x += peakWidth;
  const countryX = country ? x + gap : 0;
  if (country) x += gap + countryWidth;
  const plusX = isNew ? x + gap : 0;
  if (isNew) x += gap + plusWidth;
  const totalSvgWidth = x;

  const countryPill = country
    ? `<g transform="translate(${countryX}, 0)">
    <rect x="0.5" y="0.5" width="${countryWidth - 1}" height="27" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1"/>
    <text x="${countryWidth / 2}" y="18" text-anchor="middle" fill="#38bdf8" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700">${country}</text>
  </g>`
    : "";

  const plusPill = isNew
    ? `<g transform="translate(${plusX}, 0)">
    <rect x="0.5" y="0.5" width="${plusWidth - 1}" height="27" rx="6" fill="#064e3b" stroke="#10b981" stroke-width="1"/>
    <text x="${plusWidth / 2}" y="18" text-anchor="middle" fill="#34d399" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700">+1</text>
  </g>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalSvgWidth}" height="28" viewBox="0 0 ${totalSvgWidth} 28" role="img" aria-label="Live: ${live}, Today: ${today}, Total: ${total}, Peak: ${peak}">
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

  <!-- Today Visitors Pill -->
  <g transform="translate(${todayX}, 0)">
    <rect x="0.5" y="0.5" width="${todayWidth - 1}" height="27" rx="6" fill="#0f172a" stroke="#475569" stroke-width="1"/>
    <text x="${todayWidth / 2}" y="18" text-anchor="middle" fill="#cbd5e1" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${todayText}</text>
  </g>

  <!-- Total Visitors Pill -->
  <g transform="translate(${totalX}, 0)">
    <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="27" rx="6" fill="url(#totalBg)" stroke="#818cf8" stroke-width="1"/>
    <text x="${totalWidth / 2}" y="18" text-anchor="middle" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${totalText}</text>
  </g>

  <!-- Peak Live Pill -->
  <g transform="translate(${peakX}, 0)">
    <rect x="0.5" y="0.5" width="${peakWidth - 1}" height="27" rx="6" fill="#0f172a" stroke="#f59e0b" stroke-width="1"/>
    <text x="${peakWidth / 2}" y="18" text-anchor="middle" fill="#fbbf24" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="700" letter-spacing="0.5">${peakText}</text>
  </g>
  ${countryPill}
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

  const country = (req.headers["x-vercel-ip-country"] || "").toUpperCase().slice(0, 2);
  const type = (req.query?.type || "combined").toLowerCase();
  const windowSeconds = Math.min(Math.max(Number(req.query?.window) || 300, 30), 3600);

  const { live, total, today, peak, isNew } = await trackVisitor(visitorId, windowSeconds, country);

  let svg;
  if (type === "live") {
    svg = renderSingleSvg("LIVE", live, "#10b981");
  } else if (type === "total") {
    svg = renderSingleSvg("TOTAL", total, "#6366f1");
  } else {
    svg = renderCombinedSvg(live, total, today, peak, isNew, country);
  }

  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.status(200).send(svg);
};
