// Reads public Telegram job channels through their public web preview (t.me/s/<channel>).
import { roleMatches } from "../../src/rules";
import {
  decodeEntities,
  guessLocation,
  guessWorkMode,
  parseNaira,
  titleCompany,
  toDate,
  type Source,
  type SourceJob,
} from "./types";

/** Telegram's HTML keeps line breaks as <br> and block ends. */
function textFrom(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function parseChannelPage(html: string, channel: string, roles: string[] = []): SourceJob[] {
  const jobs: SourceJob[] = [];
  const blocks = html.split(/<div class="tgme_widget_message_wrap[^"]*"/).slice(1);
  for (const block of blocks) {
    const post = block.match(/data-post="([^"/]+)\/(\d+)"/);
    if (!post) continue;
    const textMatch = block.match(/tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue;
    const text = textFrom(textMatch[1]);
    if (text.length < 20) continue;
    const when = block.match(/datetime="([^"]+)"/)?.[1];
    const hrefs = [...textMatch[1].matchAll(/href=["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]));
    const plainUrls = [...text.matchAll(/https?:\/\/[^\s<>()]+/gi)].map((m) => m[0].replace(/[.,;]+$/, ""));
    const external = [...hrefs, ...plainUrls].filter(
      (href) =>
        /^https?:\/\//i.test(href) &&
        !/t\.me|telegram\.(me|org)|whatsapp|wa\.me|facebook\.com|(twitter|x)\.com|instagram\.com|bit\.ly\/careerblog/i.test(href),
    );
    const looksLikeJob = (href: string) =>
      /(apply|job|career|vacanc|recruit|form|greenhouse|lever|workable|smartrecruiters|bamboohr|zoho|docs\.google\.com\/forms)/i.test(href);
    const applyUrl = external.find(looksLikeJob) ?? external.find((href) => !/scholarshipregion|hoppertax/i.test(href)) ?? external[0];
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    let title = lines[0] ?? "";
    if (!roleMatches(title, roles)) {
      const hit = lines.find((line) => roleMatches(line, roles));
      if (hit) title = hit;
    }
    if (title.length > 140) title = title.slice(0, 137) + "...";
    const { company } = titleCompany(title);
    jobs.push({
      source: "Telegram channels",
      sourceUrl: `https://t.me/${post[1]}/${post[2]}`,
      applyUrl,
      title,
      company: company || "Unknown employer",
      location: guessLocation(text),
      workMode: guessWorkMode(text),
      postedAt: toDate(when),
      deadline: null,
      description: text.slice(0, 4000),
      monthlySalary: parseNaira(text),
    });
  }
  return jobs;
}

async function readChannel(username: string, roles: string[]): Promise<SourceJob[]> {
  const url = `https://t.me/s/${encodeURIComponent(username)}`;
  const res = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; JobScout/0.1; personal job search)" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Telegram channel ${username} returned ${res.status}`);
  return parseChannelPage(await res.text(), username, roles);
}

export const telegramChannels: Source = {
  id: "telegram",
  name: "Telegram channels",
  async fetchJobs(context) {
    const channels = context.telegramChannels ?? [];
    const jobs: SourceJob[] = [];
    const seen = new Set<string>();
    for (const channel of channels) {
      try {
        for (const job of await readChannel(channel, context.roles ?? [])) {
          if (seen.has(job.sourceUrl)) continue;
          seen.add(job.sourceUrl);
          jobs.push(job);
        }
      } catch (error) {
        console.warn(`[warn] Telegram ${channel} failed: ${String(error)}`);
      }
    }
    return jobs;
  },
};
