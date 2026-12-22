import { authBaseUrl } from "./auth";
import { EMPTY_PREFERENCES } from "../shared/defaults";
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
  admin?: boolean;
  adminOnly?: boolean;
}

export interface AdminJob {
  id: string;
  user_id: string;
  kind: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

export interface AdminOverview {
  depth: Record<string, number>;
  users: number;
  active_plans: number;
  stuck_tasks: number;
  open_questions: number;
  jobs: AdminJob[];
}

export interface FounderMetrics {
  users: number;
  activePlans: number;
  proUsers: number;
  jobs: number;
  shortlisted: number;
  applications: number;
  sent: number;
  replied: number;
  interviews: number;
  offers: number;
  openQuestions: number;
  aiCallsToday: number;
  emails30d: number;
  queue: Record<string, number>;
  jobsByDay: { day: string; n: number }[];
  sentByDay: { day: string; n: number }[];
}

export interface AdminUser {
  user_id: string;
  email: string;
  full_name: string;
  plan_id: string;
  paused: boolean;
  onboarding_state: string;
  created_at: string;
  scope: string | null;
}

export interface AdminPlan {
  id: string;
  name: string;
  price_naira: number;
  limits: Record<string, number | boolean>;
}

export interface AdminSource {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
  countries: string[];
  notes: string;
  terms_reviewed_at: string | null;
}

export interface AuditEntry {
  id: string;
  actor_id: string | null;
  user_id: string | null;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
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

export interface AtsResult {
  score: number;
  matched: string[];
  missing: string[];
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
  ats: AtsResult | null;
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
    url?: string;
    submitted?: boolean;
    filled?: { field: string; value: string }[];
    skipped?: { field: string; reason: string; question?: string; kind?: "text" | "choice"; options?: string[] }[];
    trace?: { at?: string; url?: string; action: string; why?: string; result?: string }[];
    pageText?: string;
  } | null;
  has_screenshot?: boolean;
  created_at: string;
  updated_at: string;
  title?: string;
  company?: string;
  source_url?: string;
}

export interface ScanStatus {
  job: { status: string; created_at: string; updated_at: string; error: string | null } | null;
  found: number;
  open: number;
  paused: boolean;
}

export interface Channel {
  id: string;
  username: string;
  title: string | null;
  enabled: boolean;
  added_at: string;
}

export interface XAccount {
  id: string;
  username: string;
  enabled: boolean;
  added_at: string;
}

export interface SourceInfo {
  id: string;
  name: string;
  kind: "api" | "rss" | "scrape" | "manual";
  catalog_enabled: boolean;
  enabled: boolean;
  notes: string;
}

export interface Integration {
  provider: "telegram" | "email" | "gmail" | "smtp";
  status: "connected" | "error" | "revoked";
  external_id: string | null;
  metadata: Record<string, unknown>;
  updated_at: string;
}

export interface EmailSender {  provider: "smtp" | "email" | "gmail";
  status: string;
  external_id: string | null;
  metadata: { host?: string; port?: number; secure?: boolean; fromEmail?: string; fromName?: string; email?: string };
  updated_at: string;
}

export interface OnboardingState {
  onboarding_state: "started" | "profile" | "cv" | "preferences" | "integrations" | "plan" | "ready";
  full_name: string;
  phone: string;
  country: string;
  timezone: string;
  marketing_consent: boolean;
  terms_accepted_at: string | null;
  plan_id: string;
  plan_name: string | null;
  has_cv: boolean;
}

export interface ApiToken {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface InterviewFeedback {
  score: number;
  strengths: string[];
  improvements: string[];
  example: string;
}

export interface Billing {
  plan_id: string;
  provider: string;
  status: string;
  current_period_end: string | null;
  trial_ends_at: string | null;
  cancel_at_period_end?: boolean;
  plan_name: string;
  price_naira: number;
  limits: Record<string, number | boolean>;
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

export const EMPTY_PREFS: Preferences = EMPTY_PREFERENCES;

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
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("jobscout:api", { detail: 1 }));
  try {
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
  } finally {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("jobscout:api", { detail: -1 }));
  }
}

export const api = {
  state: () => request<State>("/api/state"),

  onboarding: () => request<{ onboarding: OnboardingState }>("/api/onboarding"),

  saveOnboarding: (patch: Partial<{ fullName: string; phone: string; country: string; timezone: string; marketingConsent: boolean; acceptTerms: boolean; state: string }>) =>
    request<{ onboarding: OnboardingState }>("/api/onboarding", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }),

  completeOnboarding: () => request<{ ok: true }>("/api/onboarding/complete", { method: "POST" }),

  billing: () => request<{ billing: Billing | null }>("/api/billing"),

  checkout: (planId: string) =>
    request<{ authorizationUrl: string }>("/api/billing/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId }),
    }),

  cancelPlan: () => request<{ subscription: { plan_id: string; status: string } }>("/api/billing/cancel", { method: "POST" }),

  verifyPayment: (reference: string) =>
    request<{ ok: true; billing: Billing | null }>("/api/billing/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reference }),
    }),

  tokens: () => request<{ tokens: ApiToken[] }>("/api/tokens"),

  createToken: (name: string) =>
    request<{ token: string; apiToken: ApiToken }>("/api/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }),

  revokeToken: (tokenId: string) => request<{ ok: true }>(`/api/tokens/${tokenId}`, { method: "DELETE" }),

  interviewQuestions: (jobId: string) =>
    request<{ questions: string[] }>("/api/interview/questions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId }),
    }),

  interviewFeedback: (jobId: string, question: string, answer: string) =>
    request<{ feedback: InterviewFeedback }>("/api/interview/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId, question, answer }),
    }),

  adminOverview: () => request<AdminOverview>("/api/admin/overview"),

  adminMetrics: () => request<{ metrics: FounderMetrics }>("/api/admin/metrics"),

  adminPlans: () => request<{ plans: AdminPlan[] }>("/api/admin/plans"),

  adminSavePlan: (planId: string, input: { priceNaira?: number; limits?: Record<string, number | boolean> }) =>
    request<{ ok: true }>(`/api/admin/plans/${planId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),

  adminSources: () => request<{ sources: AdminSource[] }>("/api/admin/sources"),

  adminSetSource: (sourceId: string, enabled: boolean) =>
    request<{ ok: true }>(`/api/admin/sources/${sourceId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    }),

  adminSetUserPlan: (userId: string, planId: string) =>
    request<{ ok: true }>(`/api/admin/users/${userId}/plan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId }),
    }),

  adminSetUserScope: (userId: string, scope: "full" | "admin_only") =>
    request<{ ok: true }>(`/api/admin/users/${userId}/scope`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope }),
    }),

  adminUsers: (query: string) => request<{ users: AdminUser[] }>(`/api/admin/users?q=${encodeURIComponent(query)}`),

  adminPauseUser: (userId: string, paused: boolean) =>
    request<{ ok: boolean }>(`/api/admin/users/${userId}/pause`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paused }),
    }),

  adminRetryJob: (jobId: string) => request<{ ok: true }>(`/api/admin/jobs/${jobId}/retry`, { method: "POST" }),

  adminAudit: () => request<{ entries: AuditEntry[] }>("/api/admin/audit"),

  exportAccount: () => request<Record<string, unknown>>("/api/account/export"),

  deleteAccount: (confirm: string) =>
    request<{ ok: true }>("/api/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    }),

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

  xAccounts: () => request<{ accounts: XAccount[] }>("/api/x-accounts"),

  addXAccount: (username: string) =>
    request<{ account: XAccount }>("/api/x-accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username }),
    }),

  toggleXAccount: (accountId: string, enabled: boolean) =>
    request<{ account: XAccount }>(`/api/x-accounts/${accountId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    }),

  removeXAccount: (accountId: string) => request<{ ok: true }>(`/api/x-accounts/${accountId}`, { method: "DELETE" }),

  sources: () => request<{ sources: SourceInfo[] }>("/api/sources"),

  integrations: () => request<{ integrations: Integration[] }>("/api/integrations"),

  telegramLink: () => request<{ url: string; expiresInMinutes: number }>("/api/integrations/telegram/link", { method: "POST" }),

  disconnectTelegram: () => request<{ ok: true }>("/api/integrations/telegram", { method: "DELETE" }),

  emailSender: () => request<{ sender: EmailSender | null; platform: boolean }>("/api/integrations/email"),

  gmailStart: () => request<{ url: string }>("/api/integrations/email/google/start"),

  connectSmtp: (input: { host: string; port: number; secure: boolean; username: string; password: string; fromEmail: string; fromName: string }) =>
    request<{ ok: true }>("/api/integrations/email/smtp", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),

  testEmail: () => request<{ ok: true; to: string }>("/api/integrations/email/test", { method: "POST" }),

  disconnectEmail: () => request<{ ok: true }>("/api/integrations/email", { method: "DELETE" }),

  setSource: (sourceId: string, enabled: boolean) =>
    request<{ source: { source_id: string; enabled: boolean } }>(`/api/sources/${sourceId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    }),

  applications: () => request<{ applications: ApplicationSummary[]; counts?: Record<string, number> }>("/api/applications"),

  setApplicationStatus: (applicationId: string, status: string) =>
    request<{ application: { id: string; status: string } }>(`/api/applications/${applicationId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  sendApplication: (applicationId: string) =>
    request<{ ok: true; to: string; testMode: boolean; messageId: string }>(`/api/applications/${applicationId}/send`, {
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

  updateApplyTask: (taskId: string, action: "approve" | "retry" | "skip") =>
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

  scanNow: () => request<{ ok: true; jobId: string; started: boolean }>("/api/scan", { method: "POST" }),

  scanStatus: () => request<{ status: ScanStatus }>("/api/scan/status"),
};
