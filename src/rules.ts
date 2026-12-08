// Hard rules. These run in code before any AI scoring, so the model cannot talk its way past them.
import type { Job, Preferences } from "./types";

export type Verdict = { status: "pass" | "review" | "reject"; reasons: string[] };

const DAY = 86_400_000;
export const MAX_AGE_DAYS = 14;

/** Calendar date in Lagos (UTC+1, no daylight saving) as YYYY-MM-DD. */
export function lagosDate(now: Date): string {
  return new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
}

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const has = (text: string, phrase: string) => clean(phrase) !== "" && ` ${clean(text)} `.includes(` ${clean(phrase)} `);

/** Extra title words that count as the same role. */
const ALIASES: Record<string, string[]> = {
  "frontend developer": ["front end developer", "frontend engineer", "front end engineer", "react developer", "web developer"],
  "administrative officer": ["admin officer", "administrative assistant", "admin assistant", "office administrator", "office assistant"],
  "customer service": ["customer support", "customer care", "customer experience", "front desk"],
  "data entry": ["data clerk", "data entry clerk", "data entry officer"],
  "operations officer": ["operations assistant", "operations associate", "operations executive"],
  teacher: ["tutor", "instructor"],
  "solar technician": ["solar installer", "solar installation technician", "solar engineer"],
};

export function roleMatches(title: string, roles: string[]): boolean {
  return roles.some((r) => [r, ...(ALIASES[r.toLowerCase()] ?? [])].some((p) => has(title, p)));
}

const NEGATIONS = ["no", "not", "never", "without", "dont", "don t", "doesnt", "free of", "zero"];

/** True when every mention of the phrase is negated, like "no registration fee". */
function onlyNegated(text: string, phrase: string): boolean {
  const words = clean(text).split(" ");
  const target = clean(phrase).split(" ");
  let found = false;
  for (let i = 0; i + target.length <= words.length; i++) {
    if (target.every((w, k) => words[i + k] === w)) {
      found = true;
      const before = words.slice(Math.max(0, i - 3), i).join(" ");
      const negated = NEGATIONS.some((n) => before.endsWith(n) || before.includes(` ${n} `));
      if (!negated) return false;
    }
  }
  return found;
}

export function checkJob(job: Job, prefs: Preferences, now: Date = new Date()): Verdict {
  const reject: string[] = [];
  const review: string[] = [];
  const today = lagosDate(now);
  const maxAge = Math.min(prefs.maxAgeDays, MAX_AGE_DAYS);

  if (!job.postedAt) review.push("No posting date");
  else {
    const age = Math.round((Date.parse(today) - Date.parse(job.postedAt)) / DAY);
    if (Number.isNaN(age)) review.push("Posting date unreadable");
    else if (age > maxAge) reject.push(`Posted ${age} days ago`);
    else if (age < 0) review.push("Posting date is in the future");
  }
  if (job.deadline && job.deadline < today) reject.push("Deadline has passed");

  if (!roleMatches(job.title, prefs.roles)) reject.push("Not one of your roles");

  // Seniority is read from the title only. Unstated levels are left for AI extraction later.
  const title = clean(job.title);
  const senior = ["senior", "manager", "head", "director", "lead", "principal", "chief", "supervisor"];
  const junior = ["intern", "internship", "graduate trainee", "trainee", "entry level", "nysc"];
  const wantsSenior = prefs.levels.some((l) => l === "Mid level" || l === "Senior");
  const wantsJunior = prefs.levels.some((l) => l === "Internship" || l === "Graduate trainee" || l === "Entry level");
  if (senior.some((w) => has(title, w)) && !wantsSenior) reject.push("More senior than you asked for");
  if (junior.some((w) => has(title, w)) && !wantsJunior && !wantsSenior) reject.push("More junior than you asked for");

  // Job type is only judged when the advert says it plainly.
  const body = `${job.title} ${job.description}`.toLowerCase();
  const saidType =
    /\bintern(ship)?\b/.test(body) ? "Internship"
    : /\bpart[- ]time\b/.test(body) ? "Part-time"
    : /\bcontract(?:or)?\b/.test(body) ? "Contract"
    : /\bfull[- ]time\b/.test(body) ? "Full-time"
    : null;
  if (saidType && !prefs.jobTypes.includes(saidType)) reject.push(`${saidType} is switched off`);

  const company = clean(job.company);
  if (prefs.blockedCompanies.some((c) => has(company, c) || has(c, company))) reject.push("Blocked company");

  const text = `${job.title} ${job.description}`;
  const word = prefs.blockedWords.find((w) => has(text, w));
  if (word) {
    if (onlyNegated(text, word)) review.push(`Mentions "${word}" only in a negated way`);
    else reject.push(`Mentions "${word}"`);
  }

  if (job.workMode === "Unknown") review.push("Work mode not stated");
  else if (!prefs.workModes.includes(job.workMode)) reject.push(`${job.workMode} is switched off`);

  // Location applies to every job that is not remote, even when the work mode is unstated.
  if (job.workMode !== "Remote" && !prefs.relocate) {
    if (!job.location.trim()) review.push("Location not stated");
    else if (!prefs.locations.some((l) => has(job.location, l))) reject.push("Outside your locations");
  }

  const min = Number(prefs.minSalary.replace(/[^0-9]/g, ""));
  if (min > 0) {
    if (job.monthlySalary === null) {
      if (!prefs.keepUnlistedSalary) reject.push("No salary stated");
    } else if (job.monthlySalary < min) reject.push("Pay below your minimum");
  }

  if (reject.length) return { status: "reject", reasons: reject };
  if (review.length) return { status: "review", reasons: review };
  return { status: "pass", reasons: [] };
}
