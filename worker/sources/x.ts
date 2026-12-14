// Reads public X accounts through the official API v2.
import { roleMatches } from "../../src/rules";
import { guessLocation, guessWorkMode, parseNaira, titleCompany, toDate, type Source, type SourceJob } from "./types";

const API = "https://api.x.com/2";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface XPost {
  id: string;
  text: string;
  created_at?: string;
  entities?: { urls?: { expanded_url?: string }[] };
}

const SOCIAL = /(^|\.|https?:\/\/)(x\.com|twitter\.com|t\.co|t\.me|telegram\.(me|org)|whatsapp|wa\.me|facebook\.com|instagram\.com|bit\.ly\/careerblog)/i;

/** Turns one post into a job. Exported so it can be tested without the X API. */
export function parseXPost(post: XPost, username: string, roles: string[] = []): SourceJob {
  const text = String(post.text ?? "").trim();
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  let title = lines[0] ?? "";
  if (!roleMatches(title, roles)) {
    const hit = lines.find((line) => roleMatches(line, roles));
    if (hit) title = hit;
  }
  if (title.length > 140) title = title.slice(0, 137) + "...";
  const { company } = titleCompany(title);

  const links = [
    ...(post.entities?.urls ?? []).map((url) => url.expanded_url ?? ""),
    ...[...text.matchAll(/https?:\/\/[^\s<>()]+/gi)].map((match) => match[0].replace(/[.,;]+$/, "")),
  ].filter((href) => /^https?:\/\//i.test(href) && !SOCIAL.test(href));
  const looksLikeJob = (href: string) =>
    /(apply|job|career|vacanc|recruit|form|greenhouse|lever|workable|smartrecruiters|bamboohr|zoho|docs\.google\.com\/forms)/i.test(href);
  const applyUrl = links.find(looksLikeJob) ?? links[0];

  return {
    source: "X",
    sourceUrl: `https://x.com/${username}/status/${post.id}`,
    applyUrl,
    title,
    company: company || "Unknown employer",
    location: guessLocation(text),
    workMode: guessWorkMode(text),
    postedAt: toDate(post.created_at),
    deadline: null,
    description: text.slice(0, 4000),
    monthlySalary: parseNaira(text),
  };
}

async function xGet<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`X returned ${res.status}${res.status === 401 ? " (check X_BEARER_TOKEN)" : ""}`);
  return (await res.json()) as T;
}

export const xAccounts: Source = {
  id: "x",
  name: "X accounts",
  async fetchJobs(context) {
    const accounts = context.xAccounts ?? [];
    const token = process.env.X_BEARER_TOKEN;
    if (!token) throw new Error("X_BEARER_TOKEN is not set.");
    const jobs: SourceJob[] = [];
    const seen = new Set<string>();
    for (const username of accounts) {
      try {
        const user = await xGet<{ data?: { id?: string } }>(`/users/by/username/${encodeURIComponent(username)}`, token);
        if (!user.data?.id) throw new Error(`X account ${username} was not found.`);
        const feed = await xGet<{ data?: XPost[] }>(
          `/users/${user.data.id}/tweets?max_results=25&exclude=retweets,replies&tweet.fields=created_at,entities`,
          token,
        );
        for (const post of feed.data ?? []) {
          const job = parseXPost(post, username, context.roles);
          if (seen.has(job.sourceUrl)) continue;
          seen.add(job.sourceUrl);
          jobs.push(job);
        }
      } catch (error) {
        console.warn(`[warn] X ${username} failed: ${String(error)}`);
      }
      await sleep(500);
    }
    return jobs;
  },
};
