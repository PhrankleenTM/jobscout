// One shape every job source returns, so one broken source never stops the others.
import type { WorkMode } from "../../src/types";

export interface SourceJob {
  source: string;
  sourceUrl: string;
  applyUrl?: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode | "Unknown";
  postedAt: string | null; // YYYY-MM-DD
  deadline: string | null; // YYYY-MM-DD
  description: string;
  monthlySalary: number | null;
}

export interface SourceContext {
  telegramChannels?: string[];
  xAccounts?: string[];
  roles?: string[];
}

export interface Source {
  /** Stable id, matching source_catalog.id. */
  id: string;
  name: string;
  fetchJobs: (context: SourceContext) => Promise<SourceJob[]>;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Any common date string to YYYY-MM-DD, or null when it cannot be read. */
export function toDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  const iso = text.match(/\d{4}-\d{2}-\d{2}/);
  if (iso) return iso[0];
  const rfc = text.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (rfc) {
    const month = MONTHS.indexOf(rfc[2].toLowerCase().slice(0, 3)) + 1;
    if (month) return `${rfc[3]}-${String(month).padStart(2, "0")}-${rfc[1].padStart(2, "0")}`;
  }
  const dmy = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return null;
}

/** Reads naira amounts like "N500,000", "₦500k", "NGN 1,200,000". Skips fees and vague numbers. */
export function parseNaira(text: string): number | null {
  const pattern = /(?:₦|N|NGN)\s?([\d][\d,.]*)\s*(k|m)?/gi;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    const context = text.slice(Math.max(0, index - 50), index + match[0].length + 50).toLowerCase();
    if (/fee|registration|application|training|deposit|form\b/.test(context)) continue;
    if (!/salary|pay\b|monthly|per month|compensation|allowance|stipend|naira/.test(context)) continue;
    let amount = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const suffix = match[2]?.toLowerCase();
    if (suffix === "k") amount *= 1000;
    if (suffix === "m") amount *= 1_000_000;
    if (/(per annum|annual|yearly|a year)/.test(context)) amount = Math.round(amount / 12);
    // The column is a 32-bit integer, and anything this large is a misread, not a salary.
    if (amount > 100_000_000) continue;
    return Math.round(amount);
  }
  return null;
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function titleCompany(title: string): { title: string; company: string } {
  const cleaned = decodeEntities(title).replace(/\s+/g, " ").trim();
  const at = cleaned.match(/^(.*?)\s+(?:at|@)\s+(.+)$/i);
  if (at) return { title: at[1].trim(), company: at[2].trim() };
  const hiring = cleaned.match(/^(.+?)\s+(?:job recruitment|recruitment|vacancy|is hiring)/i);
  if (hiring) return { title: cleaned, company: hiring[1].trim() };
  return { title: cleaned, company: "" };
}

const STATES = [
  "Lagos", "Abuja", "Anambra", "Enugu", "Ogun", "Rivers", "Port Harcourt", "Kano", "Kaduna", "Oyo", "Ibadan",
  "Delta", "Edo", "Benin", "Kwara", "Ilorin", "Akwa Ibom", "Uyo", "Cross River", "Calabar", "Plateau", "Jos",
  "Abia", "Imo", "Owerri", "Osun", "Ondo", "Ekiti", "Kogi", "Niger", "Benue", "Borno", "Adamawa", "Bauchi",
  "Gombe", "Taraba", "Yobe", "Zamfara", "Sokoto", "Kebbi", "Jigawa", "Katsina", "Nasarawa", "Bayelsa", "Ebonyi",
];

const CITY_TO_STATE: Record<string, string> = {
  awka: "Anambra",
  onitsha: "Anambra",
  nnewi: "Anambra",
  ikeja: "Lagos",
  ikoyi: "Lagos",
  ajah: "Lagos",
  lekki: "Lagos",
  "victoria island": "Lagos",
  "yaba": "Lagos",
  asaba: "Delta",
  warri: "Delta",
  "port harcourt": "Rivers",
  aba: "Abia",
  owerri: "Imo",
  "ado ekiti": "Ekiti",
  akure: "Ondo",
  minna: "Niger",
  makurdi: "Benue",
};

/** The first Nigerian state named in the text, or empty when none is found. */
export function guessLocation(text: string): string {
  const lower = text.toLowerCase();
  for (const state of STATES) {
    const pattern = new RegExp(`\\b${state.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (pattern.test(lower)) return state;
  }
  for (const [city, state] of Object.entries(CITY_TO_STATE)) {
    if (new RegExp(`\\b${city}\\b`).test(lower)) return state;
  }
  return "";
}

export function guessWorkMode(text: string): WorkMode | "Unknown" {
  const lower = text.toLowerCase();
  if (/\bremote\b|work from home|fully remote/.test(lower)) return "Remote";
  if (/\bhybrid\b/.test(lower)) return "Hybrid";
  if (/\bon-?site\b|in office|in-office/.test(lower)) return "On-site";
  return "Unknown";
}
