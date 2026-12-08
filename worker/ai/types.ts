// The small interface every AI provider implements, so Gemini can be swapped later.
import type { Preferences } from "../../src/types";

export interface ScoreJob {
  id: string;
  title: string;
  company: string;
  location: string | null;
  workMode: string | null;
  postedAt: string | null;
  deadline: string | null;
  monthlySalary: number | null;
  description: string;
  sourceUrl: string;
}

export interface FeedbackExample {
  title: string;
  company: string;
  verdict: "good" | "no";
  reasons: string[];
  note: string;
}

export interface ScoreInput {
  job: ScoreJob;
  prefs: Preferences;
  feedback: FeedbackExample[];
}

export interface AiVerdict {
  title: string;
  company: string;
  location: string;
  workMode: "On-site" | "Hybrid" | "Remote" | "Unknown";
  level: "Internship" | "Graduate trainee" | "Entry level" | "Mid level" | "Senior" | "Unknown";
  jobType: "Full-time" | "Part-time" | "Contract" | "Internship" | "Unknown";
  monthlySalaryNaira: number | null;
  deadline: string | null;
  closed: boolean;
  scam: boolean;
  score: number;
  reasons: string[];
}

export interface AiProvider {
  name: string;
  judge: (input: ScoreInput) => Promise<AiVerdict>;
}
