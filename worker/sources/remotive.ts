import { parseNaira, stripHtml, toDate, type Source, type SourceJob } from "./types";

const API = "https://remotive.com/api/remote-jobs";
// Remotive asks for credit and a link back, and its listings are delayed 24 hours.
const NIGERIA_OK = /nigeria|africa|worldwide|anywhere|emea/i;

interface RemotiveJob {
  title?: string;
  company_name?: string;
  candidate_required_location?: string;
  job_type?: string;
  publication_date?: string;
  description?: string;
  url?: string;
  salary?: string;
}

export const remotive: Source = {
  id: "remotive",
  name: "Remotive",
  async fetchJobs() {
    const res = await fetch(API, {
      headers: { "user-agent": "JobScout/0.1 (+personal job search)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Remotive returned ${res.status}`);
    const body = (await res.json()) as { jobs?: RemotiveJob[] };
    const jobs: SourceJob[] = [];
    for (const item of body.jobs ?? []) {
      const title = String(item.title ?? "").trim();
      const url = String(item.url ?? "").trim();
      const where = String(item.candidate_required_location ?? "").trim();
      if (!title || !url) continue;
      if (where && !NIGERIA_OK.test(where)) continue;
      const description = stripHtml(String(item.description ?? ""));
      jobs.push({
        source: "Remotive",
        sourceUrl: url,
        title,
        company: String(item.company_name ?? "").trim() || "Unknown employer",
        location: where || "Remote",
        workMode: "Remote",
        postedAt: toDate(item.publication_date),
        deadline: null,
        description,
        monthlySalary: parseNaira(String(item.salary ?? "")),
      });
    }
    return jobs;
  },
};
