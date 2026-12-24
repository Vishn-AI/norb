/**
 * SSRF-guarded public web fetcher using only Web Standard APIs (Node 20 + Cloudflare Workers).
 * - Only http/https on default ports 80/443, no embedded credentials.
 * - Rejects localhost, internal TLDs, private/loopback/link-local/reserved IP literals (incl. non-dotted IPv4 and mapped IPv6).
 * - redirect: "manual" with per-hop revalidation (max 3 hops).
 * - 8s timeout, 1 MiB streaming byte cap, content-type allowlist.
 */

const BLOCKED_HOSTNAMES = new Set([
  "localhost", "metadata.google.internal", "metadata", "instance-data", "internal"
]);

function strictIpv4Octets(host) {
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return null;
  const parts = host.split(".");
  if (parts.some((p) => p.length > 1 && p.startsWith("0"))) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

export function isPrivateOrReservedIp(hostRaw) {
  const host = hostRaw.toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const v4 = strictIpv4Octets(host);
  if (v4) {
    const [a, b] = v4;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 192 && (b === 0 || b === 88)) return true;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
    if (a === 203 && b === 0) return true;
    if (a >= 224) return true; // multicast + reserved
    return false;
  }
  if (host.includes(":")) {
    if (host === "::" || host.startsWith("::")) return true; // loopback ::1, unspecified, IPv4-mapped ::ffff:
    if (/^f[cd]/.test(host)) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(host)) return true; // link-local fe80::/10
    if (host.startsWith("2001:db8") || host.startsWith("2001:0:")) return true; // docs / Teredo
    return false;
  }
  return false;
}

export function validatePublicUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim() || rawUrl.length > 2048) {
    return { ok: false, code: "invalid_url", error: "Provide a valid http(s) URL (max 2048 characters)." };
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, code: "invalid_url", error: "URL could not be parsed. Include https:// or http://." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, code: "unsupported_protocol", error: "Only http: and https: URLs are permitted." };
  }
  if (url.username || url.password) {
    return { ok: false, code: "credentials_in_url", error: "URLs with embedded credentials are not permitted." };
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, code: "port_not_allowed", error: "Only ports 80 and 443 are permitted." };
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const cleanHost = host.replace(/\.$/, "");
  if (
    !cleanHost ||
    BLOCKED_HOSTNAMES.has(cleanHost) ||
    cleanHost === "localhost" ||
    cleanHost.endsWith(".localhost") ||
    cleanHost.endsWith(".local") ||
    cleanHost.endsWith(".internal") ||
    cleanHost.endsWith(".test") ||
    cleanHost.endsWith(".invalid") ||
    cleanHost.endsWith(".example")
  ) {
    return { ok: false, code: "blocked_host", error: "Local, internal, or reserved hostnames are blocked." };
  }
  // Reject non-dotted IPv4 encodings (pure integer, hex 0x..., octal-looking strings)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(cleanHost)) {
    return { ok: false, code: "nonstandard_ip_literal", error: "Non-standard numeric IP encodings are blocked." };
  }
  // Dotted host with 4 numeric labels that failed strict validation (e.g. octal 0177.0.0.1)
  if (/^[\d.]+$/.test(cleanHost)) {
    const octets = strictIpv4Octets(cleanHost);
    if (!octets) return { ok: false, code: "invalid_ip_literal", error: "Malformed IPv4 literal." };
  }
  if (isPrivateOrReservedIp(cleanHost)) {
    return { ok: false, code: "private_ip_blocked", error: "Private, loopback, link-local, or reserved IP addresses are blocked." };
  }
  return { ok: true, url };
}

export function decodeHtmlEntities(text) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] ?? m);
}

export function extractHtmlSignals(html, finalUrl) {
  const raw = String(html);
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch = raw.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    raw.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);

  const headings = [];
  const hRe = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hm;
  while ((hm = hRe.exec(raw)) && headings.length < 25) {
    const text = decodeHtmlEntities(hm[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (text) headings.push({ level: Number(hm[1]), text: text.slice(0, 200) });
  }

  const base = new URL(finalUrl);
  const internalLinks = new Set();
  const externalLinks = new Set();
  const aRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let am;
  while ((am = aRe.exec(raw))) {
    try {
      const u = new URL(decodeHtmlEntities(am[1]), base);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      u.hash = "";
      if (u.hostname === base.hostname) internalLinks.add(u.toString());
      else externalLinks.add(u.toString());
    } catch {
      // ignore malformed hrefs
    }
  }

  const text = decodeHtmlEntities(
    raw
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim();

  const allInternal = [...internalLinks];
  const pricingLink = allInternal.find((u) => /\/(pricing|plans?|rates)(\/|$|\?)/i.test(u)) || null;
  const contactLink = allInternal.find((u) => /\/(contact|contact-us|about)(\/|$|\?)/i.test(u)) || null;

  return {
    title: titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim().slice(0, 300) : null,
    description: descMatch ? decodeHtmlEntities(descMatch[1]).trim().slice(0, 500) : null,
    headings,
    visible_text_chars: text.length,
    text_excerpt: text.slice(0, 12000),
    link_counts: { internal: internalLinks.size, external: externalLinks.size },
    internal_links_sample: allInternal.slice(0, 15),
    external_links_sample: [...externalLinks].slice(0, 10),
    discovered_routes: {
      pricing_url: pricingLink,
      contact_url: contactLink,
      pricing_mentioned_in_text: /\b(pricing|pricing plans|per month|\/mo\b|\$\d+\s*\/\s*(month|mo|yr|year))\b/i.test(text),
      contact_mentioned_in_text: /\b(contact us|get in touch|book a demo|talk to (sales|our team)|request a demo)\b/i.test(text)
    }
  };
}

async function readBodyCapped(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength > maxBytes) return { text: new TextDecoder().decode(bytes.subarray(0, maxBytes)), bytes_read: maxBytes, truncated: true };
    return { text, bytes_read: bytes.byteLength, truncated: false };
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
          total = maxBytes;
          truncated = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { merged.set(c, offset); offset += c.byteLength; }
  return { text: new TextDecoder("utf-8").decode(merged), bytes_read: total, truncated };
}

export async function fetchPublicPage(rawUrl, { fetchImpl = globalThis.fetch, timeoutMs = 8000, maxBytes = 1024 * 1024, maxRedirects = 3 } = {}) {
  if (typeof fetchImpl !== "function") {
    return { ok: false, requested_url: rawUrl, status: "fetch_failed", error: { code: "fetch_unavailable", message: "Fetch API is not available in this runtime." } };
  }
  let current = rawUrl;
  const redirectChain = [];
  const start = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const check = validatePublicUrl(current);
    if (!check.ok) {
      return { ok: false, requested_url: rawUrl, final_url: current, status: "blocked_by_ssrf_guard", error: { code: check.code, message: check.error }, redirect_chain: redirectChain };
    }
    current = check.url.toString();
    let response;
    try {
      const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
      response = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          "user-agent": "SeshaInvestigator/1.0 (+https://sesha.pages.dev; read-only public page check)",
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
          "accept-language": "en;q=0.8"
        }
      });
    } catch (err) {
      return {
        ok: false,
        requested_url: rawUrl,
        final_url: current,
        status: "fetch_failed",
        error: { code: err?.name === "TimeoutError" || err?.name === "AbortError" ? "timeout" : "network_error", message: String(err?.message || err).slice(0, 300) },
        redirect_chain: redirectChain,
        duration_ms: Date.now() - start
      };
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      try { await response.body?.cancel(); } catch { /* ignore */ }
      if (!location) {
        return { ok: false, requested_url: rawUrl, final_url: current, status: "fetch_failed", error: { code: "redirect_without_location", message: `HTTP ${response.status} redirect without Location header.` }, redirect_chain: redirectChain };
      }
      if (hop === maxRedirects) {
        return { ok: false, requested_url: rawUrl, final_url: current, status: "fetch_failed", error: { code: "too_many_redirects", message: `Exceeded ${maxRedirects} redirects.` }, redirect_chain: redirectChain };
      }
      const nextUrl = new URL(location, current).toString();
      redirectChain.push({ from: current, status: response.status, to: nextUrl });
      current = nextUrl;
      continue;
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType && !/(text\/html|application\/xhtml\+xml|text\/plain|application\/json)/.test(contentType)) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      return {
        ok: false,
        requested_url: rawUrl,
        final_url: current,
        http_status: response.status,
        status: "unsupported_content_type",
        error: { code: "unsupported_content_type", message: `Content-Type "${contentType.split(";")[0]}" is not analysed (HTML/text only).` },
        redirect_chain: redirectChain
      };
    }

    if (response.status >= 400) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      return {
        ok: false,
        requested_url: rawUrl,
        final_url: current,
        http_status: response.status,
        status: "fetch_failed",
        error: { code: "http_error_status", message: `Remote server responded with HTTP ${response.status}.` },
        redirect_chain: redirectChain,
        duration_ms: Date.now() - start
      };
    }

    let body;
    try {
      body = await readBodyCapped(response, maxBytes);
    } catch (err) {
      return {
        ok: false,
        requested_url: rawUrl,
        final_url: current,
        status: "fetch_failed",
        error: { code: "body_read_error", message: String(err?.message || err).slice(0, 300) },
        redirect_chain: redirectChain
      };
    }

    const isHtml = !contentType || /html/.test(contentType);
    const extracted = isHtml ? extractHtmlSignals(body.text, current) : { title: null, description: null, headings: [], visible_text_chars: body.text.length, text_excerpt: body.text.slice(0, 12000), link_counts: { internal: 0, external: 0 }, internal_links_sample: [], external_links_sample: [], discovered_routes: { pricing_url: null, contact_url: null, pricing_mentioned_in_text: false, contact_mentioned_in_text: false } };
    const secHeaders = ["strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options"].filter((h) => response.headers.get(h));

    return {
      ok: true,
      requested_url: rawUrl,
      final_url: current,
      http_status: response.status,
      status: "fetched",
      content_type: contentType || "text/html",
      is_https: new URL(current).protocol === "https:",
      security_headers_present: secHeaders,
      security_headers_missing: ["strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options"].filter((h) => !secHeaders.includes(h)),
      bytes_read: body.bytes_read,
      truncated_at_byte_cap: body.truncated,
      redirect_chain: redirectChain,
      fetched_at: new Date().toISOString(),
      duration_ms: Date.now() - start,
      ...extracted
    };
  }
  return { ok: false, requested_url: rawUrl, status: "fetch_failed", error: { code: "redirect_loop", message: "Redirect handling exhausted." } };
}
