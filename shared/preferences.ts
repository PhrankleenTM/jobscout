// Server-side validation for user preferences. The API and worker both use
// this so a bad JSON document cannot reach the database.
import { z } from "zod";
import { EMPTY_PREFERENCES } from "./defaults";
import type { Preferences } from "./types";

const level = z.enum(["Internship", "Graduate trainee", "Entry level", "Mid level", "Senior"]);
const workMode = z.enum(["On-site", "Hybrid", "Remote"]);
const jobType = z.enum(["Full-time", "Part-time", "Contract", "Internship"]);

export const preferencesSchema = z.object({
  roles: z.array(z.string().trim().min(1).max(80)).max(20),
  levels: z.array(level).max(5),
  jobTypes: z.array(jobType).max(4),
  workModes: z.array(workMode).max(3),
  locations: z.array(z.string().trim().min(1).max(80)).max(20),
  minSalary: z.string().trim().max(30),
  keepUnlistedSalary: z.boolean(),
  maxAgeDays: z.number().int().min(1).max(14),
  blockedCompanies: z.array(z.string().trim().max(120)).max(100),
  blockedWords: z.array(z.string().trim().max(80)).max(100),
  fullName: z.string().trim().max(120),
  email: z.string().trim().max(200),
  phone: z.string().trim().max(40),
  portfolio: z.string().trim().max(300),
  github: z.string().trim().max(300),
  linkedin: z.string().trim().max(300),
  qualification: z.string().trim().max(300),
  certifications: z.string().trim().max(500),
  yearsExperience: z.string().trim().max(40),
  availability: z.string().trim().max(120),
  expectedSalary: z.string().trim().max(60),
  relocate: z.boolean(),
  baseCv: z.string().max(200_000),
  cvName: z.string().trim().max(200),
  cvPages: z.number().int().min(0).max(100),
  hideEmployers: z.array(z.string().trim().max(120)).max(100),
  writingRules: z.string().max(10_000),
  tone: z.enum(["Formal", "Warm and direct"]),
  sources: z.array(z.string().trim().max(80)).max(30),
  minScore: z.number().int().min(0).max(100),
  dailyCap: z.number().int().min(1).max(100),
  autoSend: z.boolean(),
}) satisfies z.ZodType<Preferences>;

export const preferencesPatchSchema = preferencesSchema.partial();

/** Merges stored JSON with safe defaults, then validates the whole document. */
export function parsePreferences(value: unknown): Preferences {
  const merged =
    value && typeof value === "object" && !Array.isArray(value)
      ? { ...EMPTY_PREFERENCES, ...(value as Record<string, unknown>) }
      : EMPTY_PREFERENCES;
  return preferencesSchema.parse(merged);
}

/**
 * Lenient merge for stored data the worker must not crash on. It fills missing
 * fields and repairs array fields, but does not reject odd values.
 */
export function mergePreferences(value: unknown): Preferences {
  const stored = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const merged = { ...EMPTY_PREFERENCES, ...stored } as Preferences;
  const arrayKeys = [
    "roles", "levels", "jobTypes", "workModes", "locations",
    "blockedCompanies", "blockedWords", "hideEmployers", "sources",
  ] as const;
  for (const key of arrayKeys) {
    if (!Array.isArray(merged[key])) (merged as unknown as Record<string, unknown>)[key] = EMPTY_PREFERENCES[key];
  }
  if (typeof merged.maxAgeDays !== "number" || !Number.isFinite(merged.maxAgeDays)) merged.maxAgeDays = EMPTY_PREFERENCES.maxAgeDays;
  if (typeof merged.minScore !== "number" || !Number.isFinite(merged.minScore)) merged.minScore = EMPTY_PREFERENCES.minScore;
  if (typeof merged.dailyCap !== "number" || !Number.isFinite(merged.dailyCap)) merged.dailyCap = EMPTY_PREFERENCES.dailyCap;
  return merged;
}

export function safeParsePreferences(value: unknown): { ok: true; value: Preferences } | { ok: false; error: string } {
  try {
    return { ok: true, value: parsePreferences(value) };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { ok: false, error: error.issues.map((issue) => issue.message).join(". ") };
    }
    return { ok: false, error: "Preferences are not valid." };
  }
}
