// Gemini implementation of the AI provider, using the REST API directly.
import { buildPrompt, SYSTEM } from "./prompt";
import { AiDailyLimitError, classifyGeminiLimit } from "../../functions/api/lib/ai-budget";
import type { AiProvider, AiVerdict, ScoreInput } from "./types";

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

function model(): string {
  return process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

async function generate(prompt: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set.");
  let lastError = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${API}/${model()}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1500, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 429 || res.status >= 500) {
      const detail = await res.text().catch(() => "");
      lastError = `Gemini returned ${res.status}`;
      // A spent daily quota will not recover by retrying. Stop the run.
      if (res.status === 429 && classifyGeminiLimit(429, detail) === "day") {
        throw new AiDailyLimitError("The AI has used its calls for today. It will resume after midnight UTC.");
      }
      const retry = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retry) && retry > 0 ? retry * 1000 : 8000 * (attempt + 1);
      await sleep(wait + Math.floor(Math.random() * 1000));
      continue;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(`Gemini returned ${res.status}${body?.error?.message ? `: ${body.error.message.slice(0, 200)}` : ""}`);
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    if (!text) {
      lastError = "Gemini returned an empty answer";
      await sleep(4000);
      continue;
    }
    return text;
  }
  throw new Error(lastError || "Gemini did not answer.");
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseVerdict(text: string): AiVerdict {
  const json = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const raw = JSON.parse(json) as Record<string, unknown>;
  const score = Number(raw.score);
  const salary = raw.monthlySalaryNaira === null || raw.monthlySalaryNaira === "" ? null : Number(raw.monthlySalaryNaira);
  const deadline = typeof raw.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.deadline) ? raw.deadline : null;
  const reasons = Array.isArray(raw.reasons)
    ? raw.reasons.filter((r): r is string => typeof r === "string" && r.trim() !== "").map((r) => r.trim()).slice(0, 4)
    : [];
  return {
    title: typeof raw.title === "string" ? raw.title.trim() : "",
    company: typeof raw.company === "string" ? raw.company.trim() : "",
    location: typeof raw.location === "string" ? raw.location.trim() : "",
    workMode: oneOf(raw.workMode, ["On-site", "Hybrid", "Remote", "Unknown"], "Unknown"),
    level: oneOf(raw.level, ["Internship", "Graduate trainee", "Entry level", "Mid level", "Senior", "Unknown"], "Unknown"),
    jobType: oneOf(raw.jobType, ["Full-time", "Part-time", "Contract", "Internship", "Unknown"], "Unknown"),
    monthlySalaryNaira: Number.isFinite(salary) && (salary ?? 0) > 0 ? Math.round(salary as number) : null,
    deadline,
    closed: raw.closed === true,
    scam: raw.scam === true,
    score: Number.isFinite(score) ? Math.min(100, Math.max(0, Math.round(score))) : 0,
    reasons: reasons.length ? reasons : ["The AI gave no reason."],
  };
}

export const gemini: AiProvider = {
  name: "Gemini",
  async judge(input: ScoreInput) {
    const text = await generate(buildPrompt(input));
    return parseVerdict(text);
  },
};
