export type Level = "Internship" | "Graduate trainee" | "Entry level" | "Mid level" | "Senior";
export type WorkMode = "On-site" | "Hybrid" | "Remote";
export type JobType = "Full-time" | "Part-time" | "Contract" | "Internship";

export interface Preferences {
  // What to look for
  roles: string[];
  levels: Level[];
  jobTypes: JobType[];
  workModes: WorkMode[];
  locations: string[];
  minSalary: string; // monthly, naira. Empty means no minimum
  keepUnlistedSalary: boolean;
  maxAgeDays: number; // never above 14
  // What to avoid
  blockedCompanies: string[];
  blockedWords: string[];
  // About the applicant
  fullName: string;
  email: string;
  phone: string;
  portfolio: string;
  github: string;
  linkedin: string;
  qualification: string;
  certifications: string;
  yearsExperience: string;
  availability: string;
  expectedSalary: string;
  relocate: boolean;
  baseCv: string; // text read from the uploaded PDF
  cvName: string;
  cvPages: number;
  // How to write and apply
  hideEmployers: string[];
  writingRules: string;
  tone: "Formal" | "Warm and direct";
  sources: string[];
  minScore: number;
  dailyCap: number;
  autoSend: boolean;
}

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode | "Unknown";
  postedAt: string | null; // ISO date
  deadline: string | null; // ISO date
  description: string;
  monthlySalary: number | null;
}

export const REJECT_REASONS = [
  "Not my role",
  "Too senior",
  "Too junior",
  "Wrong location",
  "Pay too low",
  "Don't want this company",
  "Looks like a scam",
  "Old or closed",
  "Already applied",
] as const;

export interface Feedback {
  jobId: string;
  verdict: "good" | "no";
  reasons: string[];
  note: string;
}
