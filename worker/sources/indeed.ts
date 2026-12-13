import { getMessage, gmailClient, messageBodies, searchMessages } from "../gmail";
import {
  guessLocation,
  guessWorkMode,
  parseNaira,
  stripHtml,
  toDate,
  type Source,
  type SourceJob,
} from "./types";

const ANCHOR = /<a\b[^>]*href=["']([^"']*rc\/clk[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;

/** Turns one Indeed alert email into the one job it is about. */
export function parseIndeedEmail(html: string, subject: string, postedAt: string | null): SourceJob[] {
  const first = html.matchAll(ANCHOR).next().value;
  if (!first) return [];
  let url: string;
  try {
    url = new URL(first[1], "https://ng.indeed.com").toString();
  } catch {
    return [];
  }
  if (!/indeed\.com/i.test(url)) return [];
  const anchor = stripHtml(first[2]);
  if (!anchor) return [];

  const after = first.index === undefined ? 0 : first.index + first[0].length;
  const block = stripHtml(html.slice(after, after + 1200));
  const afterColon = subject.includes(":") ? subject.slice(subject.indexOf(":") + 1).trim() : subject;
  const searchContext = subject.includes(":") ? subject.slice(0, subject.indexOf(":")) : "";
  const company = (afterColon.match(/\bat\s+(.+)$/i)?.[1] ?? "")
    .replace(/\s*\d+\s+more\b.*$/i, "")
    .replace(/[.\s]+$/, "")
    .trim();
  const context = `${afterColon} ${anchor} ${block}`;
  const workMode = guessWorkMode(context);
  const location = workMode === "Remote" ? "Remote" : guessLocation(context) || guessLocation(searchContext);

  return [
    {
      source: "Indeed email alerts",
      sourceUrl: url,
      title: anchor,
      company: company || "Unknown employer",
      location,
      workMode,
      postedAt,
      deadline: null,
      description: block.slice(0, 1200),
      monthlySalary: parseNaira(context),
    },
  ];
}

export const indeedAlerts: Source = {
  id: "indeed",
  name: "Indeed email alerts",
  async fetchJobs() {
    const gmail = gmailClient();
    const ids = await searchMessages(gmail, "from:indeed newer_than:14d", 60);
    const jobs: SourceJob[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const message = await getMessage(gmail, id);
      const headers = message.payload?.headers ?? [];
      const subject = headers.find((h) => h.name?.toLowerCase() === "subject")?.value ?? "";
      const { html, text } = messageBodies(message);
      const postedAt = message.internalDate ? toDate(new Date(Number(message.internalDate))) : null;
      for (const job of parseIndeedEmail(html || text, subject, postedAt)) {
        const jk = new URL(job.sourceUrl).searchParams.get("jk") ?? job.sourceUrl;
        if (seen.has(jk)) continue;
        seen.add(jk);
        jobs.push(job);
      }
    }
    return jobs;
  },
};
