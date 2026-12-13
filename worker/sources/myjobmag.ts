import { XMLParser } from "fast-xml-parser";
import { parseNaira, stripHtml, titleCompany, toDate, type Source, type SourceJob } from "./types";

const FEED = "https://www.myjobmag.com/jobsxml.xml";

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });

export const myJobMag: Source = {
  id: "myjobmag",
  name: "MyJobMag",
  async fetchJobs() {
    const res = await fetch(FEED, {
      headers: { "user-agent": "JobScout/0.1 (+personal job search)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`MyJobMag feed returned ${res.status}`);
    const doc = parser.parse(await res.text());
    const items = doc?.rss?.channel?.item;
    const list = Array.isArray(items) ? items : items ? [items] : [];
    const jobs: SourceJob[] = [];
    for (const item of list) {
      const rawTitle = String(item.title ?? "").trim();
      const link = String(item.link ?? "").trim();
      if (!rawTitle || !link) continue;
      const { title, company } = titleCompany(rawTitle);
      const description = stripHtml(String(item.description ?? ""));
      jobs.push({
        source: "MyJobMag",
        sourceUrl: link,
        title,
        company: company || "Unknown employer",
        location: "",
        workMode: "Unknown",
        postedAt: toDate(item.pubDate),
        deadline: null,
        description,
        monthlySalary: parseNaira(`${rawTitle} ${description}`),
      });
    }
    return jobs;
  },
};
