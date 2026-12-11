import { authBaseUrl } from "./auth";
import type { Preferences } from "./types";

const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export interface Settings {
  paused: boolean;
  test_mode: boolean;
  test_email: string | null;
  auto_send_enabled: boolean;
  approvals_count: number;
  daily_send_date: string | null;
  daily_send_count: number;
}

export interface CvMeta {
  id: string;
  bucket: string;
  object_key: string;
  file_name: string;
  size_bytes: number;
  sha256: string | null;
  uploaded_at: string;
}

export interface State {
  preferences: Preferences | null;
  settings: Settings | null;
  cv: CvMeta | null;
  cvUrl: string | null;
  questions?: Question[];
}

export interface Question {
  id: string;
  job_id: string | null;
  question: string;
  context: string | null;
  answer_key: string;
  created_at: string;
  job_title: string | null;
  company: string | null;
}

export interface FoundJob {
  id: string;
  source: string;
  source_url: string;
  title: string;
  company: string;
  location: string | null;
  work_mode: string | null;
  posted_at: string | null;
  deadline: string | null;
  monthly_salary: number | null;
  status: "new" | "review" | "shortlisted" | "rejected";
  reject_reasons: string[];
  score: number | null;
  score_reasons: string | null;
  feedback_verdict: "good" | "no" | null;
  feedback_reasons: string[] | null;
  feedback_note: string | null;
  application_id: string | null;
  application_status: string | null;
  application_error: string | null;
  cover_letter: string | null;
  email_subject: string | null;
  email_body: string | null;
  cv_file_id: string | null;
  apply_method: string;
  apply_email: string | null;
  apply_url: string | null;
  found_at: string;
}

export interface ApplicationSummary {
  id: string;
  job_id: string;
  status: string;
  error: string | null;
  email_to: string | null;
  email_subject: string | null;
  sent_at: string | null;
  approved_at: string | null;
  updated_at: string;
  title: string;
  company: string;
  source_url: string;
  score: number | null;
}

export interface ApplyTask {
  id: string;
  job_id: string;
  application_id: string;
  status: "queued" | "running" | "filled" | "approved" | "submitting" | "submitted" | "blocked" | "failed";
  report: {
    reason?: string;
    submitted?: boolean;
    filled?: { field: string; value: string }[];
    skipped?: { field: string; reason: string; question?: string; kind?: "text" | "choice"; options?: string[] }[];
    pageText?: string;
  } | null;
  created_at: string;
  updated_at: string;
  title?: string;
  company?: string;
  source_url?: string;
}

export interface Channel {
  id: string;
  username: string;
  title: string | null;
  enabled: boolean;
  added_at: string;
}

export interface PreparedApplication {
  id: string;
  status: string;
  error: string | null;
  cv_file_id: string;
  file_name: string;
  cover_letter: string;
  email_subject: string;
  email_body: string;
}

export const EMPTY_PREFS: Preferences = {
  roles: [],
  levels: ["Internship", "Graduate trainee", "Entry level"],
  jobTypes: ["Full-time", "Contract"],
  workModes: ["On-site", "Hybrid", "Remote"],
  locations: ["Lagos", "Anambra"],
  minSalary: "",
  keepUnlistedSalary: true,
  maxAgeDays: 14,
  blockedCompanies: ["Rotic Aluminium Extrusion"],
  blockedWords: ["registration fee", "training fee", "application fee", "commission only", "network marketing"],
  fullName: "",
  email: "",
  phone: "",
  portfolio: "",
  github: "",
  linkedin: "",
  qualification: "",
  certifications: "",
  yearsExperience: "",
  availability: "",
  expectedSalary: "",
  relocate: false,
  baseCv: "",
  cvName: "",
  cvPages: 0,
  hideEmployers: ["Rotic Aluminium Extrusion"],
  writingRules: "",
  tone: "Warm and direct",
  sources: [],
  minScore: 70,
  dailyCap: 10,
  autoSend: false,
};

async function token(): Promise<string> {
  const res = await fetch(`${authBaseUrl}/token`, {
    credentials: "include",
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? "Your session has expired. Please sign in again."
        : `Could not reach your session (${res.status}). Try again.`,
    );
  }
  const body = (await res.json().catch(() => null)) as { token?: string } | null;
  if (!body?.token) throw new Error("Your session has expired. Please sign in again.");
  return body.token;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!BASE) throw new Error("The API address is not configured. Set VITE_API_URL.");
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      authorization: `Bearer ${await token()}`,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  state: () => request<State>("/api/state"),

  questions: () => request<{ questions: Question[] }>("/api/questions"),

  answerQuestion: (questionId: string, answer: string) =>
    request<{ ok: true; requeued: number }>(`/api/questions/${questionId}/answer`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer }),
    }),

  jobs: () => request<{ jobs: FoundJob[] }>("/api/jobs"),

  skippedJobs: () => request<{ jobs: FoundJob[] }>("/api/jobs/skipped"),

  dismissedJobs: () => request<{ jobs: FoundJob[] }>("/api/jobs/dismissed"),

  clearFeedback: (jobId: string) => request<{ ok: true }>(`/api/feedback/${jobId}`, { method: "DELETE" }),

  overrideJob: (jobId: string) =>
    request<{ job: { id: string; status: string } }>(`/api/jobs/${jobId}/override`, { method: "POST" }),

  savePreferences: (preferences: Preferences) =>
    request<{ ok: true }>("/api/preferences", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preferences }),
    }),

  updateSettings: (patch: Partial<Pick<Settings, "paused" | "test_mode" | "test_email" | "auto_send_enabled">>) =>
    request<{ ok: true; settings: Settings }>("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }),

  uploadCv: (file: File, pages: number) =>
    request<{ ok: true; cv: CvMeta }>("/api/cv/upload", {
      method: "POST",
      headers: {
        "content-type": "application/pdf",
        "x-file-name": encodeURIComponent(file.name),
        "x-cv-pages": String(pages),
      },
      body: file,
    }),

  deleteCv: () => request<{ ok: true }>("/api/cv", { method: "DELETE" }),

  saveFeedback: (jobId: string, verdict: "good" | "no", reasons: string[] = [], note = "") =>
    request<{ ok: true }>("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId, verdict, reasons, note }),
    }),

  prepare: (jobId: string) =>
    request<{ application: PreparedApplication; truth: { supported: boolean; problems: string[] } }>(
      "/api/applications/prepare",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId }) },
    ),

  cvUrl: (fileId: string) => request<{ url: string }>(`/api/cv-url/${fileId}`),

  channels: () => request<{ channels: Channel[] }>("/api/channels"),

  addChannel: (url: string) =>
    request<{ channel: Channel }>("/api/channels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    }),

  toggleChannel: (channelId: string, enabled: boolean) =>
    request<{ channel: Channel }>(`/api/channels/${channelId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    }),

  removeChannel: (channelId: string) => request<{ ok: true }>(`/api/channels/${channelId}`, { method: "DELETE" }),

  applications: () => request<{ applications: ApplicationSummary[] }>("/api/applications"),

  setApplicationStatus: (applicationId: string, status: string) =>
    request<{ application: { id: string; status: string } }>(`/api/applications/${applicationId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  sendApplication: (applicationId: string) =>
    request<{ ok: true; to: string; testMode: boolean; gmailId: string }>(`/api/applications/${applicationId}/send`, {
      method: "POST",
    }),

  markApplied: (applicationId: string) =>
    request<{ ok: true; application: { id: string; status: string } }>(`/api/applications/${applicationId}/mark-sent`, {
      method: "POST",
    }),

  reapply: (applicationId: string) =>
    request<{ application: { id: string; status: string } }>(`/api/applications/${applicationId}/reapply`, {
      method: "POST",
    }),

  applyTasks: () => request<{ tasks: ApplyTask[] }>("/api/apply-tasks"),

  createApplyTask: (jobId: string) =>
    request<{ task: ApplyTask }>("/api/apply-tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId }),
    }),

  updateApplyTask: (taskId: string, action: "approve" | "retry") =>
    request<{ task: ApplyTask }>(`/api/apply-tasks/${taskId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    }),

  taskScreenshot: async (taskId: string): Promise<Blob> => {
    if (!BASE) throw new Error("The API address is not configured.");
    const res = await fetch(`${BASE}/api/apply-tasks/${taskId}/screenshot`, {
      headers: { authorization: `Bearer ${await token()}` },
    });
    if (!res.ok) throw new Error("The screenshot is not ready yet.");
    return await res.blob();
  },

  scanNow: () => request<{ ok: true }>("/api/scan", { method: "POST" }),
};
