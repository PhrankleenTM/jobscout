import { XMLParser } from "fast-xml-parser";
import { parseNaira, stripHtml, titleCompany, toDate, type Source, type SourceJob } from "./types";

const FEED = "http://www.hotnigerianjobs.com/feed/rss.xml";

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });

const STATES = [
  "Lagos", "Abuja", "Anambra", "Enugu", "Ogun", "Rivers", "Port Harcourt", "Kano", "Kaduna", "Oyo", "Ibadan",
  "Delta", "Edo", "Benin", "Kwara", "Ilorin", "Akwa Ibom", "Uyo", "Cross River", "Calabar", "Plateau", "Jos",
  "Abia", "Imo", "Owerri", "Osun", "Ondo", "Ekiti", "Kogi", "Niger", "Benue", "Borno", "Adamawa", "Bauchi",
  "Gombe", "Taraba", "Yobe", "Zamfara", "Sokoto", "Kebbi", "Jigawa", "Katsina", "Nasarawa", "Bayelsa", "Ebonyi",
];

function findLocation(text: string): string {
  const lower = text.toLowerCase();
  for (const state of STATES) {
    if (lower.includes(state.toLowerCase())) return state;
  }
  return "";
}

function findWorkMode(text: string): SourceJob["workMode"] {
  const lower = text.toLowerCase();
  if (/\bremote\b|work from home|fully remote/.test(lower)) return "Remote";
  if (/\bhybrid\b/.test(lower)) return "Hybrid";
  if (/\bon-?site\b|in office|in-office/.test(lower)) return "On-site";
  return "Unknown";
}

export const hotNigerianJobs: Source = {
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
        location: findLocation(text),
        workMode: findWorkMode(text),
        postedAt: toDate(item.pubDate),
        deadline: null,
        description,
        monthlySalary: parseNaira(text),
      });
    }
    return jobs;
  },
};
