import { XMLParser } from "fast-xml-parser";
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

const FEED = "http://www.hotnigerianjobs.com/feed/rss.xml";

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });

export const hotNigerianJobs: Source = {
  id: "hotnigerianjobs",
  name: "HotNigerianJobs",
  async fetchJobs() {
    const res = await fetch(FEED, {
      headers: { "user-agent": "JobScout/0.1 (+personal job search)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HotNigerianJobs feed returned ${res.status}`);
    const doc = parser.parse(await res.text());
    const items = doc?.rss?.channel?.item;
    const list = Array.isArray(items) ? items : items ? [items] : [];
    const jobs: SourceJob[] = [];
    for (const item of list) {
      const rawTitle = String(item.title ?? "").trim();
      const link = String(item.link ?? "").trim();
      if (!rawTitle || !link) continue;
      const description = stripHtml(String(item.description ?? ""));
      const text = `${rawTitle} ${description}`;
      const { title, company } = titleCompany(rawTitle);
      jobs.push({
        source: "HotNigerianJobs",
        sourceUrl: link,
        title,
        company: company || "Unknown employer",
        location: guessLocation(text),
        workMode: guessWorkMode(text),
        postedAt: toDate(item.pubDate),
        deadline: null,
        description,
        monthlySalary: parseNaira(text),
      });
    }
    return jobs;
  },
};
