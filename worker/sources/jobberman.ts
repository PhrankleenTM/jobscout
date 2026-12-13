import { getMessage, gmailClient, messageBodies, searchMessages } from "../gmail";
import {
  guessLocation,
  guessWorkMode,
  parseNaira,
  stripHtml,
  titleCompany,
  toDate,
  type Source,
  type SourceJob,
} from "./types";

const ANCHOR = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
const NOT_A_JOB = /unsubscribe|preferences|privacy|terms|view in browser|contact us|help/i;

/** Jobberman wraps links as link.jobberman.com/click/.../<base64url target>. */
export function unwrapJobbermanUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)link\.jobberman\.com$/i.test(parsed.hostname)) return url;
    for (const segment of parsed.pathname.split("/").filter(Boolean)) {
      const decoded = Buffer.from(segment, "base64url").toString("utf8");
      if (/^https?:\/\//i.test(decoded)) return decoded;
    }
    return url;
  } catch {
    return url;
  }
}

/** Individual adverts only. Search pages, categories, articles and company pages are not jobs. */
function isJobUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)jobberman\.com$/i.test(parsed.hostname)) return false;
    const path = parsed.pathname;
    if (/^\/(discover|company|companies|blog|about|contact|account|learning|privacy)\b/i.test(path)) return false;
    if (/^\/jobs\/?$/i.test(path)) return false;
    if (/^\/job\//i.test(path)) return true;
    const listing = path.match(/^\/listings\/([a-z0-9-]+)\/?$/i);
    // Category pages end in a word. Adverts end in a short id that contains a digit.
    return Boolean(listing && /-[a-z0-9]*\d[a-z0-9]*(-v2)?$/i.test(listing[1]));
  } catch {
    return false;
  }
}

const GENERIC_ANCHOR = /^(apply( here| now)?|view( job)?|read more|see more|details|job details)$/i;

/** A readable title from an advert URL, for when the link text is just "Apply Here". */
function titleFromUrl(url: string): string {
  const last = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
  const words = last
    .replace(/-[a-z0-9]*\d[a-z0-9]*(-v2)?$/i, "")
    .replace(/-nigeria$/i, "")
    .replace(/-/g, " ")
    .trim();
  return words
    ? words
        .split(" ")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ")
    : "";
}

/** Turns one Jobberman alert email into jobs. Exported so it can be tested without Gmail. */
export function parseJobbermanEmail(html: string, postedAt: string | null): SourceJob[] {
  const jobs: SourceJob[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(ANCHOR)) {
    const url = unwrapJobbermanUrl(match[1]);
    if (NOT_A_JOB.test(url) || !isJobUrl(url)) continue;
    const key = url.split("?")[0];
    if (seen.has(key)) continue;
    const rawAnchor = stripHtml(match[2]);
    if (/apply now|view job|read more/i.test(rawAnchor)) continue;
    const anchor = GENERIC_ANCHOR.test(rawAnchor) || rawAnchor.length < 3 ? titleFromUrl(url) : rawAnchor;
    if (!anchor) continue;
    seen.add(key);
    const after = match.index === undefined ? 0 : match.index + match[0].length;
    const block = stripHtml(html.slice(after, after + 900));
    const context = `${anchor} ${block}`;
    const { title, company } = titleCompany(anchor);
    jobs.push({
      source: "Jobberman email alerts",
      sourceUrl: url,
      title,
      company: company || "Unknown employer",
      location: guessLocation(context),
      workMode: guessWorkMode(context),
      postedAt,
      deadline: null,
      description: block.slice(0, 1200),
      monthlySalary: parseNaira(context),
    });
  }
  return jobs;
}

export const jobbermanAlerts: Source = {
  id: "jobberman",
  name: "Jobberman email alerts",
  async fetchJobs() {
    const gmail = gmailClient();
    const ids = await searchMessages(gmail, "from:jobberman newer_than:14d", 40);
    const jobs: SourceJob[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const message = await getMessage(gmail, id);
      const { html, text } = messageBodies(message);
      const postedAt = message.internalDate ? toDate(new Date(Number(message.internalDate))) : null;
      const parsed = parseJobbermanEmail(html || text, postedAt);
      for (const job of parsed) {
        const key = job.sourceUrl.split("?")[0];
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push(job);
      }
    }
    return jobs;
  },
};
