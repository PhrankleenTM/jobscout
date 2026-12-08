// One shape every job source returns, so one broken source never stops the others.
import type { WorkMode } from "../../src/types";

export interface SourceJob {
  source: string;
  sourceUrl: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode | "Unknown";
  postedAt: string | null; // YYYY-MM-DD
  deadline: string | null; // YYYY-MM-DD
  description: string;
  monthlySalary: number | null;
}

export interface Source {
  name: string;
  fetchJobs: () => Promise<SourceJob[]>;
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

/** Reads naira amounts like "N500,000", "₦500k", "NGN 1,200,000". */
export function parseNaira(text: string): number | null {
  const match = text.match(/(?:₦|N|NGN)\s?([\d][\d,.]*)\s*(k|m)?/i);
  if (!match) return null;
  let amount = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const suffix = match[2]?.toLowerCase();
  if (suffix === "k") amount *= 1000;
  if (suffix === "m") amount *= 1_000_000;
  const around = text.toLowerCase();
  if (/(per annum|annual|yearly|a year)/.test(around)) amount = Math.round(amount / 12);
  // The column is a 32-bit integer, and anything this large is a misread, not a salary.
  if (amount > 100_000_000) return null;
  return Math.round(amount);
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function titleCompany(title: string): { title: string; company: string } {
  const cleaned = title.replace(/\s+/g, " ").trim();
  const at = cleaned.match(/^(.*?)\s+(?:at|@)\s+(.+)$/i);
  if (at) return { title: at[1].trim(), company: at[2].trim() };
  const hiring = cleaned.match(/^(.+?)\s+(?:job recruitment|recruitment|vacancy|is hiring)/i);
  if (hiring) return { title: cleaned, company: hiring[1].trim() };
  return { title: cleaned, company: "" };
}
