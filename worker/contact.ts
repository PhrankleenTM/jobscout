// Reads a job listing page and works out how to apply: email, form or unknown.
// Pure string handling, so it is safe to test without the database or network.
import { classifyApplyLink } from "../functions/api/lib/apply-kind";

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const BAD_EMAIL = /example\.com|sentry|wixpress|domain\.com|yourdomain|email\.com|@2x|\.png|\.jpg|\.webp/i;
const BOARD_DOMAIN = /(^|\.)(myjobmag|hotnigerianjobs|jobberman|indeed|linkedin|glassdoor)\.com$/i;

/** Cloudflare hides addresses as data-cfemail="hex" or /cdn-cgi/l/email-protection#hex. */
function cfDecode(hex: string): string {
  const bytes = hex.match(/.{2}/g) ?? [];
  const key = bytes[0];
  if (!key || bytes.length < 2) return "";
  const mask = parseInt(key, 16);
  return bytes
    .slice(1)
    .map((byte) => String.fromCharCode(parseInt(byte, 16) ^ mask))
    .join("");
}

export function decodeHiddenEmails(html: string): string {
  return html
    .replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex: string) => cfDecode(hex))
    .replace(/email-protection#([0-9a-f]+)/gi, (_, hex: string) => cfDecode(hex));
}

/** Undoes the common ways an address is written to stop scrapers. */
function normaliseEmailText(text: string): string {
  return text
    .replace(/&#0*64;|&commat;/gi, "@")
    .replace(/&#0*46;|&period;/gi, ".")
    .replace(/\s*[\[(]\s*at\s*[\])]\s*/gi, "@")
    .replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, ".");
}

/** True when the advert asks for an application by email, even if no address is written. */
export function emailIntent(text: string): boolean {
  const t = text.toLowerCase();
  return (
    /e-?mail[^.\n]{0,60}\b(cv|resume|application)\b/.test(t) ||
    /\b(send|submit|forward)\b[^.\n]{0,40}\b(cv|resume)\b[^.\n]{0,40}\b(to|via)\b[^.\n]{0,30}\b(e-?mail|mail)\b/.test(t) ||
    /\b(cv|resume|application)\b[^.\n]{0,40}\b(to|via)\b[^.\n]{0,20}\b(e-?mail|mail)\b/.test(t) ||
    /apply\s+(by|via)\s+e-?mail/.test(t)
  );
}

/** The best application email on a listing page.
 *  Never the job board's own address, and it prefers one near apply wording. */
export function findEmail(html: string, pageUrl: string): string | null {
  let pageHost = "";
  try {
    pageHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    // No usable page URL.
  }
  const decoded = normaliseEmailText(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " "));
  const mailto = [...html.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const plain = [...decoded.matchAll(new RegExp(EMAIL.source, "gi"))].map((m) => m[0]);
  const candidates = [...new Set([...mailto, ...plain].map((e) => e.trim().toLowerCase()))].filter((e) => !BAD_EMAIL.test(e));
  const usable = candidates.filter((e) => {
    const domain = e.split("@")[1] ?? "";
    const ownPage = pageHost && (domain === pageHost || domain.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${domain}`));
    return !ownPage && !BOARD_DOMAIN.test(domain);
  });
  const score = (e: string) => {
    const at = decoded.toLowerCase().indexOf(e);
    const near = at < 0 ? "" : decoded.slice(Math.max(0, at - 200), at + 200).toLowerCase();
    return (/send|submit|apply|application|resume|curriculum|\bcv\b|forward/.test(near) ? 2 : 0) + (/career|recruit|hr@|jobs@|talent/.test(e) ? 1 : 0);
  };
  return usable.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** A likely application or careers link on a listing page. */
export function findApplyLink(html: string, base: string): string | null {
  const hrefs = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  for (const href of hrefs) {
    if (!/(apply|career|vacanc|recruit|application|form)/i.test(href)) continue;
    if (/facebook|twitter|linkedin|instagram|whatsapp|t\.me|mailto|javascript:/i.test(href)) continue;
    try {
      const url = new URL(href, base).toString();
      if (classifyApplyLink({ url }).key === "board") continue;
      return url;
    } catch {
      // Ignore malformed links.
    }
  }
  return null;
}
