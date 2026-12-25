import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import AuthScreen from "./AuthScreen";
import CvUpload from "./CvUpload";
import Onboarding from "./Onboarding";
import Admin from "./Admin";
import Loader from "./Loader";
import BrandMark from "./BrandMark";
import CountUp from "./CountUp";
import { PasswordInput } from "./PasswordInput";
import { api, EMPTY_PREFS, type ApiToken, type ApplicationSummary, type ApplyTask, type Billing, type Channel, type EmailSender, type FoundJob, type Integration, type InterviewFeedback, type OnboardingState, type Question, type ScanStatus, type Settings, type SourceInfo, type XAccount } from "./api";
import { classifyApplyLink, type ApplyKind } from "../functions/api/lib/apply-kind";
import { authClient, authBaseUrl } from "./auth";
import { checkJob, lagosDate, MAX_AGE_DAYS } from "./rules";
import { REJECT_REASONS, type Feedback, type Job, type Preferences } from "./types";

const TABS = ["Home", "Jobs", "Settings", "Applications"] as const;
type Tab = (typeof TABS)[number] | "Admin";
// Google account linking needs the app and the auth server on one site.
// Turn this on once the custom domain is set up.
const CAN_LINK_GOOGLE = false;

const PAGE_HINTS: Record<Tab, string> = {
  Home: "",
  Jobs: "Matches, questions and form tasks.",
  Settings: "Your profile, sources and sending.",
  Applications: "Prepared, approved and sent.",
  Admin: "Queue health and users.",
};

const ICONS = {
  Home: "M4 11 12 4l8 7M6 10v10h4v-6h4v6h4V10",
  Jobs: "M4 8h16v12H4zM9 8V5h6v3M4 13h16",
  Settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6",
  Search: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm5 12 4.5 4.5",
  "About me": "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM4.5 20a7.5 7.5 0 0 1 15 0",
  Applying: "M21 3 3 10.5l7 3 3 7L21 3ZM10 13.5 21 3",
  Applications: "M4 5h16v14H4zM8 9h8M8 13h8M8 17h5",
  Feedback: "M4 5h16v11H9l-5 4V5Zm4 4h8M8 12h5",
  target: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z",
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Zm0-13a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z",
  clock: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 4v5l3 2",
  shield: "M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Zm-3 9 2 2 4-4",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 4a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  doc: "M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6M10 17h6",
  question: "M9.5 9a2.8 2.8 0 1 1 4.5 2.2c-1 .8-2 1.2-2 2.8M12 18h.01",
  info: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 8v5M12 8h.01",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  approved: "Approved",
  sending: "Sending",
  sent: "Sent",
  replied: "Replied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Skipped",
  queued: "Queued",
  running: "Filling",
  filled: "Form filled",
  submitting: "Submitting",
  submitted: "Submitted",
  blocked: "Needs you",
  failed: "Failed",
};

const STATUS_TONES: Record<string, string> = {
  draft: "muted",
  skipped: "muted",
  queued: "muted",
  approved: "accent",
  sending: "accent",
  replied: "accent",
  interview: "accent",
  running: "accent",
  submitting: "accent",
  sent: "good",
  filled: "good",
  submitted: "good",
  offer: "good",
  rejected: "danger",
  blocked: "danger",
  failed: "danger",
};

function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = STATUS_TONES[status] ?? "muted";
  return <span className={`status tone-${tone}`}>{label ?? STATUS_LABELS[status] ?? status}</span>;
}

const daysAgo = (n: number) => lagosDate(new Date(Date.now() - n * 86_400_000));

/** The AI stores reasons as JSON text. Older rows may be plain text. */
function aiReasons(text: string | null): string[] {
  if (!text) return [];
  try {
    const value = JSON.parse(text) as { reasons?: unknown };
    return Array.isArray(value.reasons) ? value.reasons.filter((r): r is string => typeof r === "string") : [];
  } catch {
    return [text];
  }
}

/** One plain line about the last scan, so an empty list is never a mystery. */
function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

function scanSummary(status: ScanStatus): string {
  if (status.paused) return "Scanning is paused.";
  const job = status.job;
  if (!job) return "No scan has run yet.";
  if (job.status === "queued") return "A scan is waiting for the worker.";
  if (job.status === "running") return "A scan is running now.";
  if (job.status === "done" && job.error) return `Last scan ${ago(job.updated_at)} stopped: ${job.error}`;
  if (job.status === "done") {
    return `Last scan ${ago(job.updated_at)} found ${status.found} in the last day.`;
  }
  return `Last scan ${ago(job.updated_at)}: ${job.status}${job.error ? ` (${job.error})` : ""}.`;
}

/** Turns terse rule reasons into calm, plain sentences. */
function friendlyReason(text: string): string {
  const t = text.trim();
  const rules: [RegExp, (match: RegExpMatchArray) => string][] = [
    [/^Posted (\d+) days ago$/i, (m) => `It was posted ${m[1]} days ago, older than your ${MAX_AGE_DAYS}-day limit.`],
    [/^Not one of your roles$/i, () => "The title is not one of the roles you picked."],
    [/^More senior than you asked for$/i, () => "This looks more senior than the levels you chose."],
    [/^More junior than you asked for$/i, () => "This looks more junior than the levels you chose."],
    [/^(.+) is switched off$/i, (m) => `${m[1]} is turned off in your preferences.`],
    [/^Blocked company$/i, () => "You marked this company as one to avoid."],
    [/^Mentions "(.+)"$/i, (m) => `The advert mentions "${m[1]}".`],
    [/^Outside your locations$/i, () => "The location is outside the places you chose."],
    [/^No salary stated$/i, () => "No pay was stated, and you asked to skip those."],
    [/^Pay below your minimum$/i, () => "The pay looks below your minimum."],
    [/^No posting date$/i, () => "There is no posting date, so I could not tell how fresh it is."],
    [/^Work mode not stated$/i, () => "It does not say whether it is remote, hybrid or on-site."],
    [/^Location not stated$/i, () => "It does not say where the job is."],
    [/^Posting date is in the future$/i, () => "The posting date looks wrong, it is in the future."],
    [/^Posting date unreadable$/i, () => "The posting date could not be read."],
    [/^Deadline has passed$/i, () => "The application deadline has passed."],
    [/^The advert looks closed$/i, () => "The advert looks closed."],
    [/^Looks like a scam$/i, () => "Something about it looks like a scam, so read it carefully."],
  ];
  for (const [pattern, phrase] of rules) {
    const match = t.match(pattern);
    if (match) return phrase(match);
  }
  return t;
}

function Tips({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="tips">
      <Icon name="info" />
      <div>
        <b>{title}</b>
        <ul>
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
    </div>
  );
}

// Made-up listings, only to show how your settings filter jobs.
const EXAMPLES: Job[] = [
  { id: "a", title: "Frontend Developer", company: "Example Fintech", location: "Ikeja, Lagos", workMode: "Hybrid", postedAt: daysAgo(2), deadline: null, description: "React, TypeScript", monthlySalary: 250000 },
  { id: "b", title: "Admin Assistant", company: "Example Logistics", location: "Awka, Anambra", workMode: "On-site", postedAt: daysAgo(30), deadline: null, description: "Records and scheduling", monthlySalary: null },
  { id: "c", title: "Office Assistant", company: "Example Ventures", location: "Lagos", workMode: "On-site", postedAt: daysAgo(1), deadline: null, description: "Applicants pay a registration fee", monthlySalary: 90000 },
];

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <div className="label">{label}</div>
      {hint && <div className="hint">{hint}</div>}
      {children}
    </div>
  );
}

function Chips<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="chips">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            type="button"
            key={o}
            className="chip"
            aria-pressed={on}
            aria-label={on ? `${o}, selected. Press to remove.` : o}
            title={on ? `Remove ${o}` : `Add ${o}`}
            onClick={() => onChange(on ? value.filter((v) => v !== o) : [...value, o])}
          >
            {o}
            {on && <span className="chip-x" aria-hidden="true">×</span>}
          </button>
        );
      })}
    </div>
  );
}

function TagList({ id, suggestions = [], value, onChange, placeholder }: { id: string; suggestions?: string[]; value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim();
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setDraft("");
  };
  // Only your values are bubbles. Suggestions show while typing, so nothing
  // you did not choose takes up space.
  return (
    <>
      {value.length > 0 && (
        <div className="chips">
          {value.map((item) => (
            <button
              type="button"
              key={item}
              className="chip"
              aria-pressed="true"
              aria-label={`${item}, selected. Press to remove.`}
              title={`Remove ${item}`}
              onClick={() => onChange(value.filter((v) => v !== item))}
            >
              {item}
              <span className="chip-x" aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <div className="add">
        <input
          id={id}
          list={`${id}-options`}
          aria-label={placeholder}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <datalist id={`${id}-options`}>
          {suggestions
            .filter((suggestion) => !value.some((v) => v.toLowerCase() === suggestion.toLowerCase()))
            .map((suggestion) => <option key={suggestion} value={suggestion} />)}
        </datalist>
        <button type="button" onClick={add}>Add</button>
      </div>
    </>
  );
}

function Toggle({ id, checked, onChange, children, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="toggle" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function Card({ icon, title, sub, children }: { icon: keyof typeof ICONS; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <span className="badge"><Icon name={icon} /></span>
        <div>
          <h2>{title}</h2>
          {sub && <p className="hint">{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Slider({ id, label, shown, min, max, step = 1, value, onChange }: { id: string; label: string; shown: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void }) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <label className="field" htmlFor={id}>
      <span className="row"><span className="label">{label}</span><output>{shown}</output></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} style={{ "--fill": fill } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Scout() {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [tab, setTab] = useState<Tab>("Home");
  const [saved, setSaved] = useState<"loading" | "saving" | "saved" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [jobs, setJobs] = useState<FoundJob[]>([]);
  const [jobsError, setJobsError] = useState("");
  const [preparing, setPreparing] = useState<string[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelDraft, setChannelDraft] = useState("");
  const [channelBusy, setChannelBusy] = useState(false);
  const [channelError, setChannelError] = useState("");
  const [xAccounts, setXAccounts] = useState<XAccount[]>([]);
  const [xDraft, setXDraft] = useState("");
  const [xBusy, setXBusy] = useState(false);
  const [xError, setXError] = useState("");
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [sourcesError, setSourcesError] = useState("");
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramError, setTelegramError] = useState("");
  const [billing, setBilling] = useState<Billing | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingError, setBillingError] = useState("");
  const [apiTokens, setApiTokens] = useState<ApiToken[]>([]);
  const [freshToken, setFreshToken] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [emailSender, setEmailSender] = useState<EmailSender | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState("");
  const [jobNotes, setJobNotes] = useState<Record<string, { kind: "email" | "cv" | "error" | "ok"; message: string }>>({});
  const [openJob, setOpenJob] = useState<string | null>(null);
  // Only one job is open at a time, so one practice state is enough.
  const [interview, setInterview] = useState<{ job: string; questions: string[]; question: string; answer: string; feedback: InterviewFeedback | null; busy: boolean }>({
    job: "",
    questions: [],
    question: "",
    answer: "",
    feedback: null,
    busy: false,
  });
  const [openApp, setOpenApp] = useState<string | null>(null);
  const [googleLinked, setGoogleLinked] = useState(() => new URLSearchParams(window.location.search).get("linked") === "google");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMessage, setLinkMessage] = useState("");
  const [smtp, setSmtp] = useState({ host: "", port: "587", username: "", password: "", fromEmail: "", fromName: "" });
  const [adminUser, setAdminUser] = useState(false);
  const [adminOnly, setAdminOnly] = useState(false);
  const [deleteDraft, setDeleteDraft] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [appCounts, setAppCounts] = useState<Record<string, number>>({});
  const [appsError, setAppsError] = useState("");
  const [sending, setSending] = useState<string[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [settingsSection, setSettingsSection] = useState<"You" | "Search" | "Connections" | "Account">("You");
  const [tasks, setTasks] = useState<ApplyTask[]>([]);
  const [taskBusy, setTaskBusy] = useState<string[]>([]);
  // Any API call lights the thin bar at the top of the page.
  const [apiBusy, setApiBusy] = useState(0);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [answerBusy, setAnswerBusy] = useState<string[]>([]);
  const [answerError, setAnswerError] = useState("");
  const [skipped, setSkipped] = useState<FoundJob[]>([]);
  const [dismissed, setDismissed] = useState<FoundJob[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState("");
  const [scanStatus, setScanStatus] = useState<ScanStatus | null>(null);
  const [rejecting, setRejecting] = useState<string[]>([]);
  const [jobFilter, setJobFilter] = useState<string>("all");
  const skipSave = useRef(true);

  useEffect(() => {
    let alive = true;
    api
      .state()
      .then((state) => {
        if (!alive) return;
        skipSave.current = true;
        setPrefs(state.preferences ?? EMPTY_PREFS);
        setSettings(state.settings);
        setQuestions(state.questions ?? []);
        setAdminUser(Boolean(state.admin));
        setAdminOnly(Boolean(state.adminOnly));
        setSaved("saved");
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setLoadError(e instanceof Error ? e.message : "Your settings could not be loaded.");
        setSaved("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .jobs()
      .then((found) => {
        if (alive) setJobs(found.jobs);
      })
      .catch((e: unknown) => {
        if (alive) setJobsError(e instanceof Error ? e.message : "Could not load your job list.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .channels()
      .then((found) => {
        if (alive) setChannels(found.channels);
      })
      .catch(() => {
        if (alive) setChannelError("Could not load your Telegram channels.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .xAccounts()
      .then((found) => {
        if (alive) setXAccounts(found.accounts);
      })
      .catch(() => {
        if (alive) setXError("Could not load your X accounts.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .sources()
      .then((found) => {
        if (alive) setSources(found.sources);
      })
      .catch(() => {
        if (alive) setSourcesError("Could not load your job sources.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .integrations()
      .then((found) => {
        if (alive) setIntegrations(found.integrations);
      })
      .catch(() => {
        if (alive) setTelegramError("Could not load your connections.");
      });
    return () => {
      alive = false;
    };
  }, []);

  const connectTelegram = async () => {
    setTelegramError("");
    setTelegramBusy(true);
    try {
      const link = await api.telegramLink();
      window.open(link.url, "_blank", "noopener");
    } catch (e) {
      setTelegramError(e instanceof Error ? e.message : "Telegram could not be connected.");
    } finally {
      setTelegramBusy(false);
    }
  };

  const disconnectTelegram = async () => {
    setTelegramError("");
    setTelegramBusy(true);
    try {
      await api.disconnectTelegram();
      setIntegrations((all) => all.filter((i) => i.provider !== "telegram"));
    } catch (e) {
      setTelegramError(e instanceof Error ? e.message : "Telegram could not be disconnected.");
    } finally {
      setTelegramBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    api
      .onboarding()
      .then((found) => {
        if (alive) setOnboarding(found.onboarding);
      })
      .catch(() => {
        // An older API has no onboarding route. Do not block the app on it.
        if (alive) setOnboarding(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .billing()
      .then((found) => {
        if (alive) setBilling(found.billing);
      })
      .catch(() => {
        // Billing may not be configured yet. Leave the card out instead of blocking.
        if (alive) setBilling(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .tokens()
      .then((found) => {
        if (alive) setApiTokens(found.tokens);
      })
      .catch(() => {
        // An older API has no token route. Leave the section empty.
      });
    return () => {
      alive = false;
    };
  }, []);

  // Paystack sends the browser back with a reference. Confirm it here so the
  // plan is active even before the webhook arrives.
  useEffect(() => {
    const raw = window.location.search;
    const reference = raw.match(/[?&](?:reference|trxref)=([^&]+)/)?.[1] ?? null;
    if (reference === null && !raw.includes("billing=done")) return;
    let alive = true;
    const cleanUrl = () => {
      const url = new URL(window.location.href);
      for (const key of ["billing", "reference", "trxref"]) url.searchParams.delete(key);
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    };
    const settle = async () => {
      if (reference) await api.verifyPayment(decodeURIComponent(reference)).catch(() => null);
      // The webhook can land a little later than the redirect.
      for (let i = 0; i < 10 && alive; i++) {
        const found = await api.billing().catch(() => null);
        if (found?.billing && found.billing.plan_id !== "free") {
          if (alive) setBilling(found.billing);
          cleanUrl();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      if (alive) cleanUrl();
    };
    void settle();
    return () => {
      alive = false;
    };
  }, []);

  const upgrade = async () => {
    setBillingError("");
    setBillingBusy(true);
    try {
      const { authorizationUrl } = await api.checkout("pro");
      window.location.href = authorizationUrl;
    } catch (e) {
      setBillingError(e instanceof Error ? e.message : "The payment page could not be opened.");
      setBillingBusy(false);
    }
  };

  const cancelPlan = async () => {
    setBillingError("");
    setBillingBusy(true);
    try {
      await api.cancelPlan();
      const found = await api.billing();
      setBilling(found.billing);
    } catch (e) {
      setBillingError(e instanceof Error ? e.message : "The plan could not be cancelled.");
    } finally {
      setBillingBusy(false);
    }
  };

  const createToken = async () => {
    setTokenBusy(true);
    try {
      const { token, apiToken } = await api.createToken("Browser extension");
      setFreshToken(token);
      setApiTokens((all) => [apiToken, ...all]);
    } catch (e) {
      setBillingError(e instanceof Error ? e.message : "The token could not be created.");
    } finally {
      setTokenBusy(false);
    }
  };

  const revokeToken = async (tokenId: string) => {
    try {
      await api.revokeToken(tokenId);
      setApiTokens((all) => all.filter((token) => token.id !== tokenId));
    } catch (e) {
      setBillingError(e instanceof Error ? e.message : "The token could not be revoked.");
    }
  };

  const exportData = async () => {
    setDeleteError("");
    try {
      const data = await api.exportAccount();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `job-scout-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Your data could not be exported.");
    }
  };

  const deleteAccount = async () => {
    setDeleteError("");
    setDeleteBusy(true);
    try {
      await api.deleteAccount(deleteDraft.trim());
      await authClient.signOut();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Your account could not be deleted.");
    } finally {
      setDeleteBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("email_connected")) setEmailMessage("Gmail connected. Send a test email to check it.");
    const returned = params.get("email_error");
    if (returned) setEmailMessage(returned);
    if (params.has("email_connected") || params.has("email_error")) {
      params.delete("email_connected");
      params.delete("email_error");
      const rest = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    }
    api
      .emailSender()
      .then((found) => {
        if (!alive) return;
        setEmailSender(found.sender);
      })
      .catch(() => {
        // An older API has no email integration route. The card stays hidden.
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!CAN_LINK_GOOGLE) return;
    let alive = true;
    fetch(`${authBaseUrl}/list-accounts`, { credentials: "include", headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return;
        const list = Array.isArray(data) ? data : Array.isArray(data?.accounts) ? data.accounts : [];
        setGoogleLinked(list.some((account: { providerId?: string }) => account.providerId === "google"));
      })
      .catch(() => {
        if (alive) setGoogleLinked(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const linkGoogle = async () => {
    setLinkBusy(true);
    setLinkMessage("");
    try {
      const res = await fetch(`${authBaseUrl}/link-social`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: `${window.location.origin}/?linked=google`,
          errorCallbackURL: `${window.location.origin}/?error=linking-failed`,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; redirect?: boolean; message?: string };
      if (!res.ok) {
        console.warn("link-social failed", res.status, data);
        setLinkMessage(res.status === 401 ? "Your session expired. Sign in again." : "Google could not be linked. Try again.");
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setLinkMessage("Google could not be opened. Try again.");
    } catch (e) {
      setLinkMessage(e instanceof Error ? e.message : "Google could not be linked.");
    } finally {
      setLinkBusy(false);
    }
  };

  const connectGmail = async () => {
    setEmailBusy(true);
    setEmailMessage("");
    try {
      const { url } = await api.gmailStart();
      window.location.href = url;
    } catch (e) {
      setEmailMessage(e instanceof Error ? e.message : "Google could not be opened.");
      setEmailBusy(false);
    }
  };

  const connectSmtp = async () => {
    setEmailBusy(true);
    setEmailMessage("");
    try {
      await api.connectSmtp({
        host: smtp.host.trim(),
        port: Number(smtp.port),
        secure: Number(smtp.port) === 465,
        username: smtp.username.trim(),
        password: smtp.password,
        fromEmail: smtp.fromEmail.trim(),
        fromName: smtp.fromName.trim(),
      });
      const found = await api.emailSender();
      setEmailSender(found.sender);
      setSmtp((all) => ({ ...all, password: "" }));
      setEmailMessage("Connected. Send a test email to check it.");
    } catch (e) {
      setEmailMessage(e instanceof Error ? e.message : "That email could not be connected.");
    } finally {
      setEmailBusy(false);
    }
  };

  const testEmail = async () => {
    setEmailBusy(true);
    setEmailMessage("");
    try {
      const result = await api.testEmail();
      setEmailMessage(`Test email sent to ${result.to}.`);
    } catch (e) {
      setEmailMessage(e instanceof Error ? e.message : "The test email failed.");
    } finally {
      setEmailBusy(false);
    }
  };

  const disconnectEmail = async () => {
    setEmailBusy(true);
    setEmailMessage("");
    try {
      await api.disconnectEmail();
      setEmailSender(null);
      setEmailMessage("Using the Job Scout sender again.");
    } catch (e) {
      setEmailMessage(e instanceof Error ? e.message : "That email could not be disconnected.");
    } finally {
      setEmailBusy(false);
    }
  };

  const toggleSource = async (source: SourceInfo, enabled: boolean) => {    setSourcesError("");
    setSources((all) => all.map((s) => (s.id === source.id ? { ...s, enabled } : s)));
    try {
      await api.setSource(source.id, enabled);
    } catch (e) {
      setSources((all) => all.map((s) => (s.id === source.id ? { ...s, enabled: source.enabled } : s)));
      setSourcesError(e instanceof Error ? e.message : "That source could not be changed.");
    }
  };

  useEffect(() => {
    let alive = true;
    api
      .applications()
      .then((found) => {
        if (alive) setApps(found.applications);
        if (alive) setAppCounts(found.counts ?? {});
      })
      .catch(() => {
        if (alive) setAppsError("Could not load your applications.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .skippedJobs()
      .then((found) => {
        if (alive) setSkipped(found.jobs);
      })
      .catch(() => {
        if (alive) setJobsError("Could not load the skipped jobs.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .dismissedJobs()
      .then((found) => {
        if (alive) setDismissed(found.jobs);
      })
      .catch(() => {
        if (alive) setJobsError("Could not load the jobs you dismissed.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!prefs) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    setSaved("saving");
    const timer = setTimeout(() => {
      api
        .savePreferences(prefs)
        .then(() => setSaved("saved"))
        .catch(() => setSaved("error"));
    }, 800);
    return () => clearTimeout(timer);
  }, [prefs]);

  // Keep server state fresh: a Telegram approval or another device shows up here within seconds.
  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const [foundJobs, foundApps, foundTasks, foundQuestions, foundScan] = await Promise.all([
          api.jobs(),
          api.applications(),
          api.applyTasks(),
          // Older API builds do not have the questions route. Keep the rest fresh.
          api.questions().catch(() => null),
          api.scanStatus().catch(() => null),
        ]);
        setJobs(foundJobs.jobs);
        setApps(foundApps.applications);
        setAppCounts(foundApps.counts ?? {});
        setTasks(foundTasks.tasks);
        if (foundQuestions) setQuestions(foundQuestions.questions);
        if (foundScan) setScanStatus(foundScan.status);
      } catch {
        // A background refresh never replaces what is already on screen with an error.
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, 10_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const set = <K extends keyof Preferences>(k: K, v: Preferences[K]) => setPrefs((p) => (p ? { ...p, [k]: v } : p));

  if (!prefs) {
    return (
      <div className="page-load">
        {loadError ? (
          <>
            <h2>Could not load your settings</h2>
            <p className="hint" role="alert">{loadError}</p>
            <button className="primary" type="button" onClick={() => window.location.reload()}>Try again</button>
          </>
        ) : (
          <>
            <h2>Loading your settings</h2>
            <Loader size={28} />
          </>
        )}
      </div>
    );
  }

  const uploadCv = async (file: File, pages: number) => {
    await api.uploadCv(file, pages);
  };

  const removeCv = async () => {
    await api.deleteCv();
  };

  const rateJob = async (job: FoundJob, verdict: "good" | "no", reasons: string[] = []): Promise<boolean> => {
    const before = jobs;
    setJobs((all) =>
      all.map((j) => (j.id === job.id ? { ...j, feedback_verdict: verdict, feedback_reasons: reasons } : j)),
    );
    try {
      await api.saveFeedback(job.id, verdict, reasons, job.feedback_note ?? "");
      if (verdict === "no") {
        setDismissed((all) => [{ ...job, feedback_verdict: "no", feedback_reasons: reasons }, ...all.filter((j) => j.id !== job.id)]);
        setJobs((all) => all.filter((j) => j.id !== job.id));
      }
      return true;
    } catch {
      setJobs(before);
      noteJob(job.id, "error", "Your feedback could not be saved. Try again.");
      return false;
    }
  };

  const startInterview = async (job: FoundJob) => {
    setInterview({ job: job.id, questions: [], question: "", answer: "", feedback: null, busy: true });
    try {
      const { questions } = await api.interviewQuestions(job.id);
      setInterview((all) => (all.job === job.id ? { ...all, questions, busy: false } : all));
    } catch (e) {
      setInterview((all) => ({ ...all, busy: false }));
      noteJob(job.id, "error", e instanceof Error ? e.message : "The questions could not be written.");
    }
  };

  const checkInterviewAnswer = async (job: FoundJob) => {
    if (!interview.question || !interview.answer.trim()) return;
    setInterview((all) => ({ ...all, busy: true, feedback: null }));
    try {
      const { feedback } = await api.interviewFeedback(job.id, interview.question, interview.answer);
      setInterview((all) => ({ ...all, feedback, busy: false }));
    } catch (e) {
      setInterview((all) => ({ ...all, busy: false }));
      noteJob(job.id, "error", e instanceof Error ? e.message : "The feedback could not be written.");
    }
  };

  useEffect(() => {
    const onChange = (event: Event) => {
      const delta = Number((event as CustomEvent<number>).detail) || 0;
      setApiBusy((count) => Math.max(0, count + delta));
    };
    window.addEventListener("jobscout:api", onChange);
    return () => window.removeEventListener("jobscout:api", onChange);
  }, []);

  const requestTask = async (job: FoundJob) => {
    setTaskBusy((all) => [...all, job.id]);
    try {
      const { task } = await api.createApplyTask(job.id);
      setTasks((all) => [task, ...all.filter((t) => t.id !== task.id)]);
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "The agent could not start.");
    } finally {
      setTaskBusy((all) => all.filter((id) => id !== job.id));
    }
  };

  const actOnTask = async (job: FoundJob, action: "approve" | "retry" | "skip") => {
    const task = tasks.find((t) => t.application_id === job.application_id);
    if (!task) return;
    setTaskBusy((all) => [...all, job.id]);
    try {
      await api.updateApplyTask(task.id, action);
      const found = await api.applyTasks();
      setTasks(found.tasks);
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "That task could not be updated.");
    } finally {
      setTaskBusy((all) => all.filter((id) => id !== job.id));
    }
  };

  const prepareJob = async (job: FoundJob) => {
    if (preparing.includes(job.id)) return;
    if (!String(prefs?.baseCv ?? "").trim()) {
      noteJob(job.id, "cv", "Upload your base CV before preparing an application.");
      return;
    }
    clearJobNote(job.id);
    setPreparing((all) => [...all, job.id]);
    setJobsError("");
    try {
      const { application, truth } = await api.prepare(job.id);
      setJobs((all) =>
        all.map((j) =>
          j.id === job.id
            ? {
                ...j,
                application_id: application.id,
                application_status: application.status,
                application_error: application.error,
                cover_letter: application.cover_letter,
                email_subject: application.email_subject,
                email_body: application.email_body,
                cv_file_id: application.cv_file_id,
              }
            : j,
        ),
      );
      if (!truth.supported) noteJob(job.id, "error", "Drafted, but the truth check found things to fix before sending. See the notes under the job.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "The application could not be prepared.";
      if (/upload your cv/i.test(message)) {
        noteJob(job.id, "cv", message);
      } else {
        noteJob(job.id, "error", message);
      }
    } finally {
      setPreparing((all) => all.filter((id) => id !== job.id));
    }
  };

  const clearJobNote = (jobId: string) =>
    setJobNotes((all) => {
      const next = { ...all };
      delete next[jobId];
      return next;
    });

  const noteJob = (jobId: string, kind: "email" | "cv" | "error" | "ok", message: string) =>
    setJobNotes((all) => ({ ...all, [jobId]: { kind, message } }));

  /** Feedback for one job, shown inside that job's own row. */
  const renderJobNote = (job: FoundJob) => {
    const note = jobNotes[job.id];
    if (!note) return null;
    return (
      <div className={`prompt ${note.kind === "error" ? "prompt-error" : note.kind === "ok" ? "prompt-ok" : ""}`} role="alert">
        <p>{note.message}</p>
        <div className="two actions">
          {(note.kind === "email" || note.kind === "cv") && (
            <button type="button" className="primary" onClick={() => { setTab("Settings"); clearJobNote(job.id); }}>
              {note.kind === "email" ? "Connect email" : "Upload CV"}
            </button>
          )}
          <button type="button" onClick={() => clearJobNote(job.id)}>{note.kind === "error" ? "Dismiss" : "Not now"}</button>
        </div>
      </div>
    );
  };

  const openCv = async (job: FoundJob) => {
    if (!job.cv_file_id) return;
    try {
      const { url } = await api.cvUrl(job.cv_file_id);
      window.open(url, "_blank", "noopener");
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "The CV could not be opened.");
    }
  };

  const addChannel = async () => {
    if (!channelDraft.trim() || channelBusy) return;
    setChannelBusy(true);
    setChannelError("");
    try {
      const { channel } = await api.addChannel(channelDraft.trim());
      setChannels((all) => [...all.filter((c) => c.id !== channel.id), channel]);
      setChannelDraft("");
    } catch (e) {
      setChannelError(e instanceof Error ? e.message : "That channel could not be added.");
    } finally {
      setChannelBusy(false);
    }
  };

  const toggleChannel = async (channel: Channel, enabled: boolean) => {
    setChannels((all) => all.map((c) => (c.id === channel.id ? { ...c, enabled } : c)));
    try {
      await api.toggleChannel(channel.id, enabled);
    } catch {
      setChannels((all) => all.map((c) => (c.id === channel.id ? { ...c, enabled: channel.enabled } : c)));
      setChannelError("That change could not be saved.");
    }
  };

  const removeChannel = async (channel: Channel) => {
    const before = channels;
    setChannels((all) => all.filter((c) => c.id !== channel.id));
    try {
      await api.removeChannel(channel.id);
    } catch {
      setChannels(before);
      setChannelError("That channel could not be removed.");
    }
  };

  const addXAccount = async () => {
    if (!xDraft.trim() || xBusy) return;
    setXBusy(true);
    setXError("");
    try {
      const { account } = await api.addXAccount(xDraft.trim());
      setXAccounts((all) => [...all.filter((a) => a.id !== account.id), account]);
      setXDraft("");
    } catch (e) {
      setXError(e instanceof Error ? e.message : "That X account could not be added.");
    } finally {
      setXBusy(false);
    }
  };

  const toggleXAccount = async (account: XAccount, enabled: boolean) => {
    setXAccounts((all) => all.map((a) => (a.id === account.id ? { ...a, enabled } : a)));
    try {
      await api.toggleXAccount(account.id, enabled);
    } catch {
      setXAccounts((all) => all.map((a) => (a.id === account.id ? { ...a, enabled: account.enabled } : a)));
      setXError("That change could not be saved.");
    }
  };

  const removeXAccount = async (account: XAccount) => {
    const before = xAccounts;
    setXAccounts((all) => all.filter((a) => a.id !== account.id));
    try {
      await api.removeXAccount(account.id);
    } catch {
      setXAccounts(before);
      setXError("That X account could not be removed.");
    }
  };

  const updateSetting = async (patch: Partial<Pick<Settings, "paused" | "test_mode" | "test_email" | "auto_send_enabled">>) => {
    if (!settings) return;
    setSettingsError("");
    const before = settings;
    setSettings({ ...settings, ...patch });
    try {
      const result = await api.updateSettings(patch);
      setSettings(result.settings);
    } catch {
      setSettings(before);
      setSettingsError("That setting could not be saved.");
    }
  };

  const markApplied = async (job: FoundJob) => {
    if (!job.application_id) return;
    try {
      await api.markApplied(job.application_id);
      setJobs((all) => all.filter((j) => j.application_id !== job.application_id));
      await refreshApps();
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "That could not be marked as applied.");
    }
  };

  const reapply = async (job: FoundJob) => {
    if (!job.application_id) return;
    try {
      await api.reapply(job.application_id);
      const found = await api.jobs();
      setJobs(found.jobs);
      await refreshApps();
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "That application could not be reset.");
    }
  };

  const overrideJob = async (job: FoundJob) => {
    try {
      await api.overrideJob(job.id);
      setSkipped((all) => all.filter((j) => j.id !== job.id));
      const found = await api.jobs();
      setJobs(found.jobs);
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "That job could not be moved back to review.");
    }
  };

  const bringBack = async (job: FoundJob) => {
    try {
      await api.clearFeedback(job.id);
      setDismissed((all) => all.filter((j) => j.id !== job.id));
      const found = await api.jobs();
      setJobs(found.jobs);
    } catch (e) {
      noteJob(job.id, "error", e instanceof Error ? e.message : "That job could not be brought back.");
    }
  };

  const saveAnswer = async (question: Question) => {
    const answer = (answerDrafts[question.id] ?? "").trim();
    if (!answer) {
      setAnswerError("Type an answer first.");
      return;
    }
    setAnswerError("");
    setAnswerBusy((all) => [...all, question.id]);
    try {
      const result = await api.answerQuestion(question.id, answer);
      setQuestions((all) => all.filter((q) => q.question !== question.question));
      setAnswerDrafts((all) => {
        const next = { ...all };
        delete next[question.id];
        return next;
      });
      if (result.requeued > 0) {
        const found = await api.applyTasks();
        setTasks(found.tasks);
      }
    } catch (e) {
      setAnswerError(e instanceof Error ? e.message : "That answer could not be saved.");
    } finally {
      setAnswerBusy((all) => all.filter((id) => id !== question.id));
    }
  };

  const applyKind = (job: FoundJob): ApplyKind =>
    classifyApplyLink({
      url: job.apply_url ?? job.source_url,
      source: job.source,
      applyMethod: job.apply_method,
    });

  /** Why this job cannot be automated, in plain words. */
  const manualReason = (job: FoundJob): string => {
    const kind = applyKind(job);
    if (kind.key === "board") {
      return `${kind.site ?? "That job board"} does not allow automated applications. Open it and apply yourself.`;
    }
    if (kind.key === "ats" || kind.key === "form") {
      return `${kind.site ?? "This employer"} uses an application form. Prepare the application, then let the agent fill it.`;
    }
    return "No application email was found, so this one has to be applied to by hand.";
  };

  const scanJob = scanStatus?.job ?? null;
  const scanActive = scanning || scanJob?.status === "queued" || scanJob?.status === "running";
  const scanLabel = scanning ? "Starting..." : scanJob?.status === "running" ? "Scanning..." : scanJob?.status === "queued" ? "Queued..." : "Scan now";

  const scanNow = async () => {
    if (scanning) return;
    setScanning(true);
    setScanMessage("");
    try {
      const result = await api.scanNow();
      setScanMessage(
        result.started
          ? "Scan started. New jobs will appear here in a few minutes."
          : "Scan queued. It will run when the worker starts.",
      );
      const found = await api.scanStatus();
      setScanStatus(found.status);
    } catch (e) {
      setScanMessage(e instanceof Error ? e.message : "The scan could not be started.");
    } finally {
      setScanning(false);
    }
  };

  const refreshApps = async () => {
    try {
      const found = await api.applications();
      setApps(found.applications);
      setAppCounts(found.counts ?? {});
    } catch {
      setAppsError("Could not load your applications.");
    }
  };

  const setAppStatus = async (applicationId: string, status: string) => {
    setAppsError("");
    try {
      await api.setApplicationStatus(applicationId, status);
      setJobs((all) => all.map((j) => (j.application_id === applicationId ? { ...j, application_status: status } : j)));
      await refreshApps();
    } catch (e) {
      setAppsError(e instanceof Error ? e.message : "That change could not be saved.");
    }
  };

  const sendApp = async (job: FoundJob) => {
    if (!job.application_id || sending.includes(job.application_id)) return;
    const applicationId = job.application_id;
    setSending((all) => [...all, applicationId]);
    setJobsError("");
    try {
      const result = await api.sendApplication(applicationId);
      setJobs((all) => all.filter((j) => j.application_id !== applicationId));
      clearJobNote(job.id);
      if (result.testMode) setJobsError(`Test email sent to ${result.to}, not the employer.`);
      await refreshApps();
    } catch (e) {
      const message = e instanceof Error ? e.message : "The email could not be sent.";
      if (/connect your email/i.test(message)) {
        noteJob(job.id, "email", message);
      } else {
        noteJob(job.id, "error", message);
      }
      await refreshApps();
    } finally {
      setSending((all) => all.filter((id) => id !== applicationId));
    }
  };

  const text = (k: "fullName" | "email" | "phone" | "portfolio" | "github" | "linkedin" | "qualification" | "certifications" | "yearsExperience" | "availability" | "expectedSalary" | "minSalary", label: string, placeholder = "", type = "text") => (
    <label className="field" htmlFor={k}>
      <span className="label">{label}</span>
      <input id={k} type={type} value={prefs[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
    </label>
  );

  const rate = (jobId: string, patch: Partial<Feedback>) =>
    setFeedback((all) => {
      const old = all.find((f) => f.jobId === jobId) ?? { jobId, verdict: "good" as const, reasons: [], note: "" };
      return [...all.filter((f) => f.jobId !== jobId), { ...old, ...patch }];
    });

  // Only applications that actually went out. Drafts and approved-but-unsent stay on their job card.
  const SENT_STATUSES = ["sent", "replied", "interview", "offer", "rejected"];
  const visibleApps = apps.filter((app) => SENT_STATUSES.includes(app.status));
  // The list is capped, so the total comes from the server counts when present.
  const sentCount = Object.keys(appCounts).length
    ? SENT_STATUSES.reduce((total, status) => total + (appCounts[status] ?? 0), 0)
    : visibleApps.length;
  const funnelCount = (status: string) => appCounts[status] ?? visibleApps.filter((app) => app.status === status).length;
  const responses = funnelCount("replied") + funnelCount("interview") + funnelCount("offer");
  const responseRate = sentCount ? Math.round((responses / sentCount) * 100) : 0;

  const jobGroup = (job: FoundJob) => {
    const task = tasks.find((t) => t.application_id === job.application_id);
    if (task && (task.status === "blocked" || task.status === "failed")) return "Needs you";
    if (job.application_status && ["draft", "approved", "sending"].includes(job.application_status)) return "In progress";
    if (job.status === "review") return "Review";
    return "New";
  };
  const JOB_GROUPS = ["New", "Review", "In progress", "Needs you"] as const;
  const shownJobs = jobFilter === "all" ? jobs : jobs.filter((job) => jobGroup(job) === jobFilter);
  const jobCount = (group: string) => jobs.filter((job) => jobGroup(job) === group).length;

  // Staff accounts see the admin panels only, never jobs or applications.
  if (adminOnly) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark"><Icon name="target" /></span>
            Job Scout
          </div>
          <div className="topbar-actions">
            <span className="save-state">Staff</span>
            <button className="link signout" type="button" onClick={() => authClient.signOut()}>Sign out</button>
          </div>
        </header>
        <main>
          <div className="page-head">
            <h1>Admin</h1>
            <p className="hint">Operations only.</p>
          </div>
          <Admin />
        </main>
      </div>
    );
  }

  // A new account finishes setup before it sees the dashboard.
  if (onboarding && onboarding.onboarding_state !== "ready") {
    return (
      <Onboarding
        profile={onboarding}
        prefs={prefs}
        onChangeCv={(cv) => setPrefs((p) => (p ? { ...p, ...cv } : p))}
        onProfile={async (patch) => {
          const saved = await api.saveOnboarding(patch);
          setOnboarding(saved.onboarding);
        }}
        onPrefs={set}
        onUploadCv={uploadCv}
        onRemoveCv={removeCv}
        onFinish={async () => {
          await api.completeOnboarding();
          setOnboarding((current) => (current ? { ...current, onboarding_state: "ready" } : current));
        }}
      />
    );
  }

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="brand">
          <BrandMark size={26} />
          Job Scout
        </div>
        <nav className="js-tabs">
          {(adminUser ? [...TABS, "Admin" as const] : TABS).map((t) => (
            <button type="button" className="js-tabs__t" key={t} aria-current={t === tab ? "page" : undefined} onClick={() => { setTab(t); window.scrollTo({ top: 0 }); }}>
              <Icon name={t === "Admin" ? "shield" : t} /><span>{t}{t === "Jobs" && questions.length > 0 && <i className="nb">{questions.length}</i>}</span>
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <span className={`save-state ${saved === "error" ? "bad" : ""}`} aria-live="polite">
            {saved === "loading" ? "" : saved === "saving" ? "Saving..." : saved === "error" ? "Not saved" : "Saved"}
          </span>
          <button className="link signout" type="button" onClick={() => authClient.signOut()}>Sign out</button>
        </div>
      </header>

      <div className={`api-bar${apiBusy > 0 ? " on" : ""}`} aria-hidden="true" />
      <main id="main" key={tab}>
        <div className="page-head">
          <h1>{tab}</h1>
          {PAGE_HINTS[tab] && <p className="hint">{PAGE_HINTS[tab]}</p>}
        </div>
        {tab === "Admin" && <Admin />}
        {tab === "Jobs" && (
          <>
            {questions.length > 0 && (
              <section className="card questions">
                <div className="card-head">
                  <span className="badge"><Icon name="question" /></span>
                  <div>
                    <h2>Questions before applying</h2>
                    <p className="hint">A form asked something I cannot answer truthfully. Answer once and I will reuse it.</p>
                  </div>
                </div>
                {answerError && <p className="error" role="alert">{answerError}</p>}
                {questions.map((q) => {
                  const where = [q.job_title, q.company].filter(Boolean).join(" at ") || "A form";
                  const options = q.context?.includes("Options:") ? q.context.split("Options:")[1]?.trim() : "";
                  return (
                    <div className="question" key={q.id}>
                      <b>{q.question}</b>
                      <p className="hint">
                        {where}
                        {options ? ` · Choose one: ${options}` : ""}
                      </p>
                      <div className="add">
                        <input
                          aria-label={`Answer for ${q.question}`}
                          placeholder={options ? "Type the option that fits" : "Type your answer"}
                          value={answerDrafts[q.id] ?? ""}
                          onChange={(e) => setAnswerDrafts((all) => ({ ...all, [q.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void saveAnswer(q);
                          }}
                        />
                        <button type="button" onClick={() => void saveAnswer(q)} disabled={answerBusy.includes(q.id)}>
                          {answerBusy.includes(q.id) ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Saving...</span> : "Save answer"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
            <section className="card">
              <div className="card-head">
                <span className="badge"><Icon name="Search" /></span>
                <div>
                  <h2>Found for you</h2>
                  <p className="hint">
                    {jobs.length ? `${jobs.length} fresh listings from your sources.` : "No jobs on screen yet."}{" "}
                    {scanStatus ? scanSummary(scanStatus) : ""}
                  </p>
                </div>
                <button className="link scan-now" type="button" onClick={scanNow} disabled={scanActive}>
                  {scanActive ? <span className="btn-busy" aria-busy="true"><Loader size={13} />{scanLabel}</span> : "Scan now"}
                </button>
              </div>
              {scanActive && (
                <div className="scan-live" role="status" aria-live="polite">
                  <Loader size={16} />
                  <span>
                    <b>{scanJob?.status === "running" ? "Scan running" : "Scan queued"}</b>
                    {scanJob?.status === "running"
                      ? " · reading your sources and checking each job now."
                      : " · it starts as soon as the worker is free."}
                  </span>
                  <span className="scan-dot" aria-hidden="true" />
                </div>
              )}
              {scanMessage && !scanActive && <p className="hint">{scanMessage}</p>}
              <div className="chips">
                <button type="button" className="chip" aria-pressed={jobFilter === "all"} onClick={() => setJobFilter("all")}>All open ({jobs.length})</button>
                {JOB_GROUPS.map((group) => (
                  <button type="button" key={group} className="chip" aria-pressed={jobFilter === group} onClick={() => setJobFilter(group)}>
                    {group} ({jobCount(group)})
                  </button>
                ))}
              </div>
              {jobsError && <p className="error" role="alert">{jobsError}</p>}
              {jobs.length === 0 ? (
                <div className="empty">
                  <img className="empty-art" src="/brand/product/jobscout-empty-state.svg" alt="" width={120} height={120} />
                  <b>Nothing left to review</b>
                  <p className="hint">
                    Everything open is either already applied to or marked "Not for me". A new scan will add more, or bring one back from the lists below.
                  </p>
                </div>
              ) : shownJobs.length === 0 ? (
                <p className="hint">No open jobs in that group.</p>
              ) : null}
              {shownJobs.map((job) => (
                <article className={`job-row ${openJob === job.id ? "open" : ""}`} key={job.id}>
                  <div className="job-main">
                    <button
                      type="button"
                      className="job-summary"
                      aria-expanded={openJob === job.id}
                      aria-controls={`job-${job.id}`}
                      onClick={() => setOpenJob(openJob === job.id ? null : job.id)}
                    >
                      <span className="job-summary-text">
                        <span className="row">
                          <b>{job.title}</b>
                          {Date.now() - Date.parse(job.found_at) < 86_400_000 && <span className="badge-new">New</span>}
                          {job.score !== null && <span className={`score ${job.status}`}>{job.score}</span>}
                        </span>
                        <span className="hint">
                          {[job.company, job.location, job.work_mode, job.posted_at, job.monthly_salary ? `₦${job.monthly_salary.toLocaleString("en-NG")}/month` : null].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="chev" aria-hidden="true">{openJob === job.id ? "−" : "+"}</span>
                    </button>
                    <div className="job-details" id={`job-${job.id}`} hidden={openJob !== job.id}>
                    {aiReasons(job.score_reasons).length > 0 && (
                      <ul className="reasons">
                        {aiReasons(job.score_reasons).map((reason) => <li key={reason}>{reason}</li>)}
                      </ul>
                    )}
                    {job.status === "review" && job.score === null && (
                      <Tips title="Worth a look" items={job.reject_reasons.map(friendlyReason)} />
                    )}
                    {job.application_status !== "sent" && (
                      <>
                        <div className="two actions job-actions">
                          <button type="button" className="yes" aria-pressed={job.feedback_verdict === "good"} onClick={() => { setRejecting((all) => all.filter((id) => id !== job.id)); void rateJob(job, "good"); }}>Good match</button>
                          <button type="button" className="no" aria-pressed={rejecting.includes(job.id)} onClick={() => setRejecting((all) => (all.includes(job.id) ? all.filter((id) => id !== job.id) : [...all, job.id]))}>Not for me</button>
                        </div>
                        {rejecting.includes(job.id) && (
                          <>
                            <p className="hint">Pick a reason. The job stays until you do.</p>
                            <div className="chips">
                              {REJECT_REASONS.map((reason) => (
                                <button
                                  type="button"
                                  key={reason}
                                  className="chip"
                                  onClick={async () => {
                                    if (await rateJob(job, "no", [reason])) {
                                      setRejecting((all) => all.filter((id) => id !== job.id));
                                    }
                                  }}
                                >
                                  {reason}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </>
                    )}
                    {job.application_status !== "sent" && (
                      job.apply_email ? (
                        <div className="two actions job-actions">
                          <button type="button" onClick={() => prepareJob(job)} disabled={preparing.includes(job.id)}>
                            {preparing.includes(job.id) ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Preparing...</span> : job.application_id ? "Prepare again" : "Prepare application"}
                          </button>
                          {job.cv_file_id && (
                            <button type="button" onClick={() => openCv(job)}>Download CV</button>
                          )}
                        </div>
                      ) : (
                        <>
                          <p className="hint">{manualReason(job)}</p>
                          <div className="two actions job-actions">
                            <button type="button" onClick={() => prepareJob(job)} disabled={preparing.includes(job.id)}>
                              {preparing.includes(job.id) ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Preparing...</span> : job.application_id ? "Prepare again" : "Prepare CV and letter"}
                            </button>
                            <a className="button" href={job.apply_url ?? job.source_url} target="_blank" rel="noreferrer">Apply manually</a>
                            {job.cv_file_id && (
                              <button type="button" onClick={() => openCv(job)}>Download CV</button>
                            )}
                            {job.application_id && (
                              <button type="button" onClick={() => markApplied(job)}>Mark as applied</button>
                            )}
                          </div>
                        </>
                      )
                    )}
                    {job.application_id && (
                      <div className="prepared">
                        {job.application_status === "sent" ? (
                          <div className="sent-row">
                            <StatusBadge status="sent" label="Application Sent" />
                            <button type="button" onClick={() => reapply(job)}>Reapply</button>
                          </div>
                        ) : (
                          <>
                        {job.application_error ? (
                          <div className="fix-note">
                            <Icon name="info" />
                            <div>
                              <b>One thing to fix before sending</b>
                              <p>{job.application_error}</p>
                            </div>
                          </div>
                        ) : (
                          <p className="ok">Checked against your CV. Ready for your review.</p>
                        )}
                        {job.ats && (
                          <div className="ats">
                            <div className="ats-head">
                              <b>ATS match {job.ats.score}%</b>
                              <span className="ats-bar" aria-hidden="true">
                                <span style={{ width: `${job.ats.score}%` }} />
                              </span>
                            </div>
                            {job.ats.missing.length > 0 ? (
                              <p className="hint">
                                In the advert but not the draft (add only if true): {job.ats.missing.slice(0, 8).join(", ")}
                              </p>
                            ) : (
                              <p className="hint">Every important keyword from the advert appears in the draft.</p>
                            )}
                          </div>
                        )}
                        {job.cover_letter && (
                          <details>
                            <summary>Cover letter</summary>
                            <pre>{job.cover_letter}</pre>
                          </details>
                        )}
                        {job.email_subject && (
                          <details>
                            <summary>Email: {job.email_subject}</summary>
                            <pre>{job.email_body}</pre>
                          </details>
                        )}
                        <div className="two actions job-actions">
                          {job.application_status === "draft" && job.apply_email && (
                            <>
                              <button type="button" className="yes" onClick={() => setAppStatus(job.application_id as string, "approved")}>Approve</button>
                              <button type="button" className="no" onClick={() => setAppStatus(job.application_id as string, "skipped")}>Skip</button>
                            </>
                          )}
                          {job.application_status === "approved" && job.apply_email && (
                            <>
                              <p className="hint">Application email: {job.apply_email}</p>
                              <button type="button" className="primary" disabled={sending.includes(job.application_id as string)} onClick={() => sendApp(job)}>
                                {sending.includes(job.application_id as string) ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Sending...</span> : "Send application"}
                              </button>
                            </>
                          )}
                          {job.application_status && !["draft", "approved"].includes(job.application_status) && (
                            <StatusBadge status={job.application_status} />
                          )}
                        </div>
                          </>
                        )}
                      </div>
                    )}
                    {job.application_id && (
                      <ApplyTaskPanel
                        task={tasks.find((t) => t.application_id === job.application_id) ?? null}
                        busy={taskBusy.includes(job.id)}
                        onRequest={() => void requestTask(job)}
                        onAction={(action) => void actOnTask(job, action)}
                      />
                    )}
                    <details className="interview">
                      <summary>Interview practice</summary>
                      {interview.job !== job.id || interview.questions.length === 0 ? (
                        <button type="button" onClick={() => void startInterview(job)} disabled={interview.busy && interview.job === job.id}>
                          {interview.busy && interview.job === job.id ? (
                            <span className="btn-busy" aria-busy="true"><Loader size={13} />Writing questions...</span>
                          ) : (
                            "Get likely questions"
                          )}
                        </button>
                      ) : null}
                      {interview.job === job.id && interview.questions.length > 0 && (
                        <>
                          <p className="hint">Pick a question, write your answer, then ask for feedback.</p>
                          <div className="chips">
                            {interview.questions.map((q) => (
                              <button type="button" key={q} className="chip" aria-pressed={interview.question === q} onClick={() => setInterview((all) => ({ ...all, question: q, feedback: null }))}>
                                {q}
                              </button>
                            ))}
                          </div>
                          {interview.question && (
                            <>
                              <textarea value={interview.answer} onChange={(e) => setInterview((all) => ({ ...all, answer: e.target.value }))} placeholder="Your answer, in your own words..." />
                              <button type="button" onClick={() => void checkInterviewAnswer(job)} disabled={interview.busy || !interview.answer.trim()}>
                                {interview.busy ? (
                                  <span className="btn-busy" aria-busy="true"><Loader size={13} />Checking...</span>
                                ) : (
                                  "Get feedback"
                                )}
                              </button>
                            </>
                          )}
                          {interview.feedback && (
                            <div className="interview-feedback">
                              <p><b>Score {interview.feedback.score}/100</b></p>
                              {interview.feedback.strengths.length > 0 && <p className="ok">Strong: {interview.feedback.strengths.join(" ")}</p>}
                              {interview.feedback.improvements.length > 0 && (
                                <ul>
                                  {interview.feedback.improvements.map((item) => <li key={item}>{item}</li>)}
                                </ul>
                              )}
                              {interview.feedback.example && (
                                <details>
                                  <summary>A stronger answer</summary>
                                  <p>{interview.feedback.example}</p>
                                </details>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </details>
                      {jobNotes[job.id] && renderJobNote(job)}
                    </div>
                  </div>
                  <a href={job.source_url} target="_blank" rel="noreferrer">Open</a>
                </article>
              ))}
            </section>
            <section className="card">
              <details>
                <summary>Skipped jobs ({skipped.length})</summary>
                <p className="hint">Jobs your rules rejected. Override one if it was a mistake.</p>
                {skipped.length === 0 && <p className="hint">Nothing skipped yet.</p>}
                {skipped.map((job) => (
                  <article className="job-row" key={job.id}>
                    <div>
                      <b>{job.title}</b>
                      <p className="hint">{[job.company, job.location, job.posted_at].filter(Boolean).join(" · ")}</p>
                      <Tips title="Why it was skipped" items={(job.reject_reasons.length ? job.reject_reasons : ["The rules rejected it."]).map(friendlyReason)} />
                      {renderJobNote(job)}
                    </div>
                    <button type="button" onClick={() => overrideJob(job)}>Override</button>
                  </article>
                ))}
              </details>
            </section>
            <section className="card">
              <details>
                <summary>Not for me ({dismissed.length})</summary>
                <p className="hint">Hidden from your list. Bring one back any time.</p>
                {dismissed.length === 0 && <p className="hint">Nothing hidden.</p>}
                {dismissed.map((job) => (
                  <article className="job-row" key={job.id}>
                    <div>
                      <b>{job.title}</b>
                      <p className="hint">{[job.company, job.location, job.posted_at].filter(Boolean).join(" · ")}</p>
                      {(job.feedback_reasons ?? []).length > 0 && <p className="verdict">{(job.feedback_reasons ?? []).join(", ")}</p>}
                      {renderJobNote(job)}
                    </div>
                    <button type="button" className="restore" onClick={() => bringBack(job)}>Bring back</button>
                  </article>
                ))}
              </details>
            </section>
          </>
        )}

        {tab === "Home" && (
          <>
            <section className="welcome">
              <p className="welcome-kicker">Welcome{prefs.fullName ? `, ${prefs.fullName.split(" ")[0]}` : ""}</p>
              <h1>Your job search, <em>handled</em>.</h1>
              <p className="hint">
                It finds openings that fit you, writes the CV and letter, and keeps every application in one place.
              </p>
              <div className="two actions">
                <button type="button" className="primary" onClick={() => setTab("Jobs")}>
                  {jobs.length ? `Review ${jobs.length} open job${jobs.length === 1 ? "" : "s"}` : "See your jobs"}
                </button>
                <button type="button" onClick={() => setTab("Settings")}>Set your preferences</button>
              </div>
            </section>
            <div className="welcome-stats">
              <button type="button" className="stat" onClick={() => setTab("Jobs")}><b><CountUp value={jobs.length} /></b><span>open jobs</span></button>
              <button type="button" className="stat" onClick={() => setTab("Applications")}><b><CountUp value={sentCount} /></b><span>applications</span></button>
              <button type="button" className="stat" onClick={() => setTab("Settings")}><b>{emailSender ? "On" : "Off"}</b><span>sending email</span></button>
            </div>
            <Card icon="target" title="How it works" sub="Three steps, then you review.">
              <ol className="steps">
                <li><b>Find</b><span>It scans your sources and drops anything that does not fit.</span></li>
                <li><b>Write</b><span>For each match it drafts a CV and cover letter from your own CV.</span></li>
                <li><b>Send</b><span>You approve, it sends from your email, and it tracks the reply.</span></li>
              </ol>
            </Card>
            <Card icon="clock" title="Right now" sub="A quick look at where things stand.">
              <p className="hint">{scanStatus ? scanSummary(scanStatus) : "No scan has run yet."}</p>
              <p className="hint">
                {questions.length
                  ? `${questions.length} form question${questions.length === 1 ? "" : "s"} waiting for your answer.`
                  : "No form questions are waiting."}
              </p>
              <div className="two actions">
                <button type="button" onClick={() => setTab("Jobs")}>Go to jobs</button>
                <button type="button" onClick={scanNow} disabled={scanActive}>
                  {scanActive ? <span className="btn-busy" aria-busy="true"><Loader size={13} />{scanLabel}</span> : "Scan now"}
                </button>
              </div>
              {scanMessage && <p className="hint">{scanMessage}</p>}
            </Card>
          </>
        )}

        {tab === "Settings" && (
          <>
            <div className="subtabs" role="tablist" aria-label="Settings sections">
              {(["You", "Search", "Connections", "Account"] as const).map((section) => (
                <button
                  type="button"
                  key={section}
                  role="tab"
                  aria-selected={settingsSection === section}
                  className="chip"
                  onClick={() => setSettingsSection(section)}
                >
                  {section}
                </button>
              ))}
            </div>
            {settingsSection === "You" && (
              <>
            <Card icon="About me" title="Contact">
              {text("fullName", "Full name")}
              <div className="two">
                {text("email", "Email you apply with", "you@example.com", "email")}
                {text("phone", "Phone number", "Your number", "tel")}
              </div>
            </Card>
            <Card icon="link" title="Links">
              {text("portfolio", "Portfolio", "https://", "url")}
              {text("github", "GitHub", "https://", "url")}
              {text("linkedin", "LinkedIn", "https://", "url")}
            </Card>
            <Card icon="doc" title="Background" sub="Used to answer application questions.">
              {text("qualification", "Highest qualification")}
              {text("certifications", "Certifications")}
              <div className="two">
                {text("yearsExperience", "Years of experience", "For example, 1")}
                {text("availability", "When can you start?", "For example, in 2 weeks")}
              </div>
              {text("expectedSalary", "Expected monthly pay (₦)", "Used when asked")}
            </Card>
            <Card icon="doc" title="Base CV" sub="Upload your original CV. Tailored versions will use only what is in it.">
              <CvUpload
                cv={prefs}
                onChange={(cv) => setPrefs((p) => (p ? { ...p, ...cv } : p))}
                onFile={uploadCv}
                onRemove={removeCv}
              />
            </Card>
            <h2 className="page-heading">Applying</h2>
            <Card icon="doc" title="How it writes">
              <Field label="Tone">
                <div className="segmented">
                  {(["Warm and direct", "Formal"] as const).map((t) => (
                    <button type="button" key={t} aria-pressed={prefs.tone === t} onClick={() => set("tone", t)}>{t}</button>
                  ))}
                </div>
              </Field>
              <label className="field" htmlFor="rules">
                <span className="label">Writing rules</span>
                <textarea id="rules" rows={7} value={prefs.writingRules} onChange={(e) => set("writingRules", e.target.value)} />
              </label>
              <Field label="Leave these employers off my CV"><TagList id="hide" placeholder="Add an employer" value={prefs.hideEmployers} onChange={(v) => set("hideEmployers", v)} /></Field>
            </Card>
              </>
            )}
            {settingsSection === "Search" && (
              <>
            <Card icon="target" title="What you want" sub="The scout only hunts for these.">
              <Field label="Roles"><TagList id="role" placeholder="Add another role" suggestions={["Frontend developer", "Administrative officer", "Customer service", "Data entry", "Operations officer", "Teacher", "Solar technician"]} value={prefs.roles} onChange={(v) => set("roles", v)} /></Field>
              <Field label="Experience level"><Chips options={["Internship", "Graduate trainee", "Entry level", "Mid level", "Senior"] as const} value={prefs.levels} onChange={(v) => set("levels", v)} /></Field>
              <Field label="Job type"><Chips options={["Full-time", "Part-time", "Contract", "Internship"] as const} value={prefs.jobTypes} onChange={(v) => set("jobTypes", v)} /></Field>
            </Card>
            <Card icon="pin" title="Where">
              <Field label="Work mode"><Chips options={["On-site", "Hybrid", "Remote"] as const} value={prefs.workModes} onChange={(v) => set("workModes", v)} /></Field>
              <Field label="Locations"><TagList id="location" placeholder="Add a city or state" suggestions={["Lagos", "Anambra", "Abuja", "Enugu", "Port Harcourt"]} value={prefs.locations} onChange={(v) => set("locations", v)} /></Field>
              <Toggle id="relocate" checked={prefs.relocate} onChange={(v) => set("relocate", v)}>I can relocate, so show any location</Toggle>
            </Card>
            <Card icon="clock" title="Pay and freshness">
              {text("minSalary", "Minimum monthly pay (₦)", "No minimum")}
              <Toggle id="unlisted" checked={prefs.keepUnlistedSalary} onChange={(v) => set("keepUnlistedSalary", v)}>Keep jobs that don't state pay</Toggle>
              <Slider id="age" label="Posted within" shown={`${prefs.maxAgeDays} days`} min={1} max={MAX_AGE_DAYS} value={prefs.maxAgeDays} onChange={(v) => set("maxAgeDays", v)} />
            </Card>
            <Card icon="shield" title="Never show me" sub="Include your current employer so it never gets an application.">
              <Field label="Companies"><TagList id="company" placeholder="Add a company" value={prefs.blockedCompanies} onChange={(v) => set("blockedCompanies", v)} /></Field>
              <Field label="Adverts that mention"><TagList id="word" placeholder="Add a word or phrase" value={prefs.blockedWords} onChange={(v) => set("blockedWords", v)} /></Field>
            </Card>
            <Card icon="Search" title="Where to look">
              <div className="list">
                {sources.map((source) => (
                  <Toggle
                    key={source.id}
                    id={`src-${source.id}`}
                    checked={source.enabled}
                    disabled={!source.catalog_enabled}
                    onChange={(on) => void toggleSource(source, on)}
                  >
                    <b>{source.name}</b>
                    <small>
                      {source.catalog_enabled
                        ? source.kind === "api" ? "Official feed" : source.kind === "rss" ? "RSS feed" : "Reads public listings"
                        : "Not available yet"}
                    </small>
                  </Toggle>
                ))}
                {sources.length === 0 && !sourcesError && <p className="hint">Loading your sources...</p>}
              </div>
              {sourcesError && <p className="error" role="alert">{sourcesError}</p>}
              <Field label="Telegram channels" hint="Paste a public channel link. The scout reads every enabled channel each day.">
                <div className="add">
                  <input
                    id="telegram-channel"
                    aria-label="Telegram channel link"
                    placeholder="https://t.me/jobsregion"
                    value={channelDraft}
                    onChange={(e) => setChannelDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addChannel();
                      }
                    }}
                  />
                  <button type="button" onClick={addChannel} disabled={channelBusy}>
                    {channelBusy ? "Checking..." : "Add"}
                  </button>
                </div>
                {channelError && <p className="error" role="alert">{channelError}</p>}
                {channels.length > 0 && (
                  <div className="list">
                    {channels.map((channel) => (
                      <div className="channel-row" key={channel.id}>
                        <Toggle id={`tg-${channel.id}`} checked={channel.enabled} onChange={(on) => toggleChannel(channel, on)}>
                          <b>@{channel.username}</b>
                          <small>{channel.title ?? "Public channel"}</small>
                        </Toggle>
                        <button type="button" className="link" onClick={() => removeChannel(channel)}>Remove</button>
                      </div>
                    ))}
                  </div>
                )}
              </Field>
              <Field label="X accounts" hint="Add a public X account. The scout reads its recent posts each day.">
                <div className="add">
                  <input
                    id="x-account"
                    aria-label="X account handle or link"
                    placeholder="@jobscout or https://x.com/jobscout"
                    value={xDraft}
                    onChange={(e) => setXDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addXAccount();
                      }
                    }}
                  />
                  <button type="button" onClick={addXAccount} disabled={xBusy}>
                    {xBusy ? "Adding..." : "Add"}
                  </button>
                </div>
                {xError && <p className="error" role="alert">{xError}</p>}
                {xAccounts.length > 0 && (
                  <div className="list">
                    {xAccounts.map((account) => (
                      <div className="channel-row" key={account.id}>
                        <Toggle id={`x-${account.id}`} checked={account.enabled} onChange={(on) => toggleXAccount(account, on)}>
                          <b>@{account.username}</b>
                          <small>Public account</small>
                        </Toggle>
                        <button type="button" className="link" onClick={() => removeXAccount(account)}>Remove</button>
                      </div>
                    ))}
                  </div>
                )}
              </Field>
            </Card>
              </>
            )}
            {settingsSection === "Connections" && (
              <>
            <Card icon="link" title="Telegram" sub="Get approvals and run summaries in your Telegram chat.">
              {integrations.some((i) => i.provider === "telegram" && i.status === "connected") ? (
                <div className="channel-row">
                  <p className="hint">Connected. Approvals and run summaries arrive here.</p>
                  <button type="button" className="link" onClick={disconnectTelegram} disabled={telegramBusy}>
                    {telegramBusy ? "Working..." : "Disconnect"}
                  </button>
                </div>
              ) : (
                <>
                  <p className="hint">Open the Job Scout bot and press Start to connect this account.</p>
                  <button type="button" onClick={connectTelegram} disabled={telegramBusy}>
                    {telegramBusy ? "Opening..." : "Connect Telegram"}
                  </button>
                </>
              )}
              {telegramError && <p className="error" role="alert">{telegramError}</p>}
            </Card>
            {CAN_LINK_GOOGLE && (
            <Card icon="link" title="Sign-in methods" sub="Use Google or your password for this same account.">
              {googleLinked ? (
                <p className="ok">Google is linked. You can sign in with Google or your password.</p>
              ) : (
                <>
                  <p className="hint">Link Google once. After that either method opens this account.</p>
                  <button type="button" onClick={() => void linkGoogle()} disabled={linkBusy}>
                    {linkBusy ? "Opening Google..." : "Link Google sign-in"}
                  </button>
                </>
              )}
              {linkMessage && <p className="error" role="alert">{linkMessage}</p>}
            </Card>
            )}
            <Card
              icon="Applying"
              title="Sending email"
              sub={
                emailSender?.provider === "gmail"
                  ? `Sending from ${emailSender.external_id ?? emailSender.metadata.email ?? "your Gmail"}`
                  : emailSender?.provider === "smtp"
                    ? `Sending from ${emailSender.external_id ?? "your address"}`
                    : "Connect your email or SMTP to send applications."
              }
            >
              {emailSender?.provider === "gmail" || emailSender?.provider === "smtp" ? (
                <>
                  <p className="hint">
                    {emailSender.provider === "gmail"
                      ? "Connected with Google. Applications go out from your address."
                      : `Connected through ${emailSender.metadata.host ?? "your mail server"}.`}
                  </p>
                  <div className="two actions">
                    <button type="button" onClick={() => void testEmail()} disabled={emailBusy}>
                      {emailBusy ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Sending...</span> : "Send test email"}
                    </button>
                    <button type="button" onClick={() => void disconnectEmail()} disabled={emailBusy}>Disconnect</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="hint">
                    Send applications from your own address. Sign in with Google once and allow sending. Google may show
                    an "unverified app" warning until Job Scout is verified. We never see your password.
                  </p>
                  <button type="button" className="primary" onClick={() => void connectGmail()} disabled={emailBusy}>
                    {emailBusy ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Opening Google...</span> : "Connect Gmail"}
                  </button>
                  <details>
                    <summary>Use another email provider</summary>
                    <div className="two">
                      <label className="field" htmlFor="smtp-host">
                        <span className="label">Mail server</span>
                        <input id="smtp-host" placeholder="smtp.gmail.com" value={smtp.host} onChange={(e) => setSmtp((a) => ({ ...a, host: e.target.value }))} />
                      </label>
                      <label className="field" htmlFor="smtp-port">
                        <span className="label">Port</span>
                        <input id="smtp-port" inputMode="numeric" value={smtp.port} onChange={(e) => setSmtp((a) => ({ ...a, port: e.target.value }))} />
                      </label>
                      <label className="field" htmlFor="smtp-user">
                        <span className="label">Username</span>
                        <input id="smtp-user" autoComplete="username" placeholder="you@gmail.com" value={smtp.username} onChange={(e) => setSmtp((a) => ({ ...a, username: e.target.value }))} />
                      </label>
                      <label className="field" htmlFor="smtp-pass">
                        <span className="label">Password or app password</span>
                        <PasswordInput id="smtp-pass" autoComplete="current-password" value={smtp.password} onChange={(e) => setSmtp((a) => ({ ...a, password: e.target.value }))} />
                      </label>
                      <label className="field" htmlFor="smtp-from">
                        <span className="label">Send from</span>
                        <input id="smtp-from" type="email" placeholder="you@gmail.com" value={smtp.fromEmail} onChange={(e) => setSmtp((a) => ({ ...a, fromEmail: e.target.value }))} />
                      </label>
                      <label className="field" htmlFor="smtp-name">
                        <span className="label">Your name on the email</span>
                        <input id="smtp-name" value={smtp.fromName} onChange={(e) => setSmtp((a) => ({ ...a, fromName: e.target.value }))} />
                      </label>
                    </div>
                    <button type="button" onClick={() => void connectSmtp()} disabled={emailBusy}>
                      {emailBusy ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Checking the server...</span> : "Connect email"}
                    </button>
                  </details>
                </>
              )}
              {emailMessage && <p className="hint" role="status">{emailMessage}</p>}
            </Card>
            <Card icon="Applying" title="Sending">
              {settings && (
                <>
                  <Toggle id="pause" checked={settings.paused} onChange={(v) => updateSetting({ paused: v })}>
                    <b>Pause everything</b><small>Stops all sending at once</small>
                  </Toggle>
                  <Toggle id="testmode" checked={settings.test_mode} onChange={(v) => updateSetting({ test_mode: v })}>
                    <b>Test mode</b><small>Sends only to your own address, never the employer</small>
                  </Toggle>
                  {settings.test_mode && (
                    <label className="field" htmlFor="test-email">
                      <span className="label">Test address</span>
                      <input
                        id="test-email"
                        type="email"
                        value={settings.test_email ?? ""}
                        onChange={(e) => setSettings((s) => (s ? { ...s, test_email: e.target.value } : s))}
                        onBlur={(e) => updateSetting({ test_email: e.target.value })}
                      />
                    </label>
                  )}
                </>
              )}
              <Slider id="score" label="Minimum match score" shown={`${prefs.minScore}`} min={40} max={95} step={5} value={prefs.minScore} onChange={(v) => set("minScore", v)} />
              <Slider id="cap" label="Daily limit" shown={`${prefs.dailyCap} a day`} min={1} max={20} value={prefs.dailyCap} onChange={(v) => set("dailyCap", v)} />
              <Toggle id="auto" checked={settings?.auto_send_enabled ?? false} disabled={(settings?.approvals_count ?? 0) < 20} onChange={(v) => updateSetting({ auto_send_enabled: v })}>
                <b>Auto-send strong matches</b>
                <small>
                  {(settings?.approvals_count ?? 0) < 20
                    ? `${settings?.approvals_count ?? 0} of 20 approvals so far`
                    : "On: sends only jobs that pass every check"}
                </small>
              </Toggle>
              {settingsError && <p className="error" role="alert">{settingsError}</p>}
            </Card>
              </>
            )}
            {settingsSection === "Account" && (
              <>
            <Card icon="shield" title="Plan and billing">
              {billing ? (
                <>
                  <p>
                    <b>{billing.plan_name}</b>
                    {billing.price_naira > 0 ? ` · ₦${billing.price_naira.toLocaleString()} per month` : " · free"}
                  </p>
                  <p className="hint">
                    {billing.status === "past_due"
                      ? "The last payment failed. Update your card on Paystack to keep Pro."
                      : billing.status === "canceled" || billing.cancel_at_period_end
                        ? billing.current_period_end
                          ? `Ends on ${new Date(billing.current_period_end).toLocaleDateString()}. It will not renew.`
                          : "Cancelled. It will not renew."
                        : billing.current_period_end
                          ? `Renews on ${new Date(billing.current_period_end).toLocaleDateString()}`
                          : "No renewal date."}
                  </p>
                  {billing.plan_id !== "pro" ? (
                    <button type="button" className="primary" onClick={upgrade} disabled={billingBusy}>
                      {billingBusy ? "Opening..." : "Upgrade to Pro"}
                    </button>
                  ) : billing.status === "active" && !billing.cancel_at_period_end ? (
                    <button type="button" className="link" onClick={cancelPlan} disabled={billingBusy}>
                      {billingBusy ? "Working..." : "Cancel plan"}
                    </button>
                  ) : null}
                </>
              ) : (
                <p className="hint">Your plan is not loaded yet.</p>
              )}
              {billingError && <p className="error" role="alert">{billingError}</p>}
            </Card>
            <Card icon="link" title="Browser extension" sub="Clip the job you are looking at into Job Scout. Create a token and paste it into the extension once.">
              {apiTokens.length > 0 && (
                <ul className="token-list">
                  {apiTokens.map((token) => (
                    <li key={token.id}>
                      <span>
                        {token.name}
                        <span className="hint"> · {token.last_used_at ? `last used ${new Date(token.last_used_at).toLocaleDateString()}` : "never used"}</span>
                      </span>
                      <button type="button" className="link" onClick={() => void revokeToken(token.id)}>Revoke</button>
                    </li>
                  ))}
                </ul>
              )}
              {freshToken && (
                <div className="token-fresh">
                  <p className="hint">Copy this now. It is shown only once.</p>
                  <code>{freshToken}</code>
                </div>
              )}
              <button type="button" onClick={() => void createToken()} disabled={tokenBusy}>
                {tokenBusy ? "Creating..." : "Create extension token"}
              </button>
            </Card>
            <Card icon="About me" title="Your data" sub="Download everything we store, or delete your account for good.">
              <div className="two actions">
                <button type="button" onClick={() => void exportData()}>Export my data</button>
              </div>
              <Field label="Delete account" hint="This removes your profile, CVs, jobs and applications. Type DELETE to confirm.">
                <div className="add">
                  <input
                    aria-label="Type DELETE to confirm"
                    placeholder="DELETE"
                    value={deleteDraft}
                    onChange={(e) => setDeleteDraft(e.target.value)}
                  />
                  <button type="button" onClick={() => void deleteAccount()} disabled={deleteBusy || deleteDraft.trim() !== "DELETE"}>
                    {deleteBusy ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </Field>
              {deleteError && <p className="error" role="alert">{deleteError}</p>}
            </Card>
            <Card icon="doc" title="Legal">
              <p className="hint">
                <a href="/terms.html" target="_blank" rel="noreferrer">Terms of service</a> ·{" "}
                <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy policy</a>
              </p>
            </Card>
              </>
            )}
          </>
        )}

        {tab === "Applications" && (
          <>

          <Card icon="Applications" title="Applications" sub="Sent applications and their outcomes.">
            {appsError && <p className="error" role="alert">{appsError}</p>}
            {sentCount === 0 ? (
              <div className="empty">
                <img className="empty-art" src="/brand/product/jobscout-empty-state.svg" alt="" width={120} height={120} />
                <b>No sent applications yet</b>
                <p className="hint">Prepare and send one from the Jobs tab and it will appear here.</p>
                <button type="button" onClick={() => setTab("Jobs")}>Go to jobs</button>
              </div>
            ) : (
              <>
                <div className="funnel">
                  {SENT_STATUSES.map((status) => (
                    <span className="funnel-step" key={status}>
                      <b>{funnelCount(status)}</b>
                      <span>{status}</span>
                    </span>
                  ))}
                  <span className="funnel-step funnel-response">
                    <b>{responseRate}%</b>
                    <span>reply rate</span>
                  </span>
                </div>
                {visibleApps.length === 0 && (
                  <p className="hint">Your sent applications are older than the latest list below. They are still counted.</p>
                )}
                {visibleApps.map((app) => {
                    const open = openApp === app.id;
                    return (
                      <article className={`job-row ${open ? "open" : ""}`} key={app.id}>
                        <div className="job-main">
                          <button
                            type="button"
                            className="job-summary"
                            aria-expanded={open}
                            aria-controls={`app-${app.id}`}
                            onClick={() => setOpenApp(open ? null : app.id)}
                          >
                            <span className="job-summary-text">
                              <span className="row">
                                <b>{app.title}</b>
                                <StatusBadge status={app.status} />
                              </span>
                              <span className="hint">
                                {[app.company, app.sent_at ? new Date(app.sent_at).toLocaleDateString() : null].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                            <span className="chev" aria-hidden="true">{open ? "−" : "+"}</span>
                          </button>
                          <div className="job-details" id={`app-${app.id}`} hidden={!open}>
                            {app.email_to && <p className="hint">Email: {app.email_to}</p>}
                            {app.error && <p className="error">{app.error}</p>}
                            {["sent", "replied", "interview", "offer", "rejected"].includes(app.status) && (
                              <Field label="Outcome">
                                <div className="chips">
                                  {(["replied", "interview", "offer", "rejected"] as const).map((outcome) => (
                                    <button type="button" key={outcome} className="chip" aria-pressed={app.status === outcome} onClick={() => setAppStatus(app.id, outcome)}>
                                      {outcome}
                                    </button>
                                  ))}
                                </div>
                              </Field>
                            )}
                            <div className="actions app-actions">
                              <a className="button" href={app.source_url} target="_blank" rel="noreferrer">Open job</a>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
              </>
            )}
          </Card>
            <Card icon="Feedback" title="How your rules work" sub="Three made-up examples show how your settings filter listings.">
              <details className="examples">
                <summary>Show the examples</summary>
            {EXAMPLES.map((job) => {
              const v = checkJob(job, prefs);
              const f = feedback.find((x) => x.jobId === job.id);
              return (
                <article className={`card job ${v.status}`} key={job.id}>
                  <div className="card-head">
                    <span className="avatar" aria-hidden="true">{job.company.replace("Example ", "")[0]}</span>
                    <div>
                      <h2>{job.title}</h2>
                      <p className="hint">{job.company} · {job.location} · {job.workMode}</p>
                    </div>
                  </div>
                  <div className="verdict">{v.status === "pass" ? "Passes your rules" : `${v.status === "reject" ? "Rejected" : "Check this"}: ${v.reasons.join(", ")}`}</div>
                  <div className="two actions">
                    <button type="button" className="yes" aria-pressed={f?.verdict === "good"} onClick={() => rate(job.id, { verdict: "good", reasons: [] })}>Good match</button>
                    <button type="button" className="no" aria-pressed={f?.verdict === "no"} onClick={() => rate(job.id, { verdict: "no" })}>Not for me</button>
                  </div>
                  {f?.verdict === "no" && (
                    <Field label="Why not?">
                      <Chips options={REJECT_REASONS} value={f.reasons as (typeof REJECT_REASONS)[number][]} onChange={(r) => rate(job.id, { reasons: r })} />
                      {f.reasons.includes("Don't want this company") && !prefs.blockedCompanies.includes(job.company) && (
                        <button type="button" className="link" onClick={() => set("blockedCompanies", [...prefs.blockedCompanies, job.company])}>Skip {job.company} from now on</button>
                      )}
                    </Field>
                  )}
                  {f && <input id={`note-${job.id}`} aria-label="Note for the scout" placeholder="Tell the scout anything else" value={f.note} onChange={(e) => rate(job.id, { note: e.target.value })} />}
                </article>
              );
            })}
              </details>
            </Card>
          </>
        )}

        

        <footer>
          {saved === "saving" && "Saving to your account..."}
          {saved === "saved" && "Saved to your account."}
          {saved === "error" && "Could not save. Check your connection and try again."}
          {saved === "loading" && "Loading your settings..."} The scout checks your sources once a day.
        </footer>
      </main>
    </div>
  );
}

/** The form-filling task for one job: start it, then check and approve it. */
function ApplyTaskPanel({
  task,
  busy,
  onRequest,
  onAction,
}: {
  task: ApplyTask | null;
  busy: boolean;
  onRequest: () => void;
  onAction: (action: "approve" | "retry" | "skip") => void;
}) {
  const [shot, setShot] = useState<string | null>(null);
  const screenshotKey = task?.has_screenshot ? `${task.id}:${task.updated_at}` : null;

  useEffect(() => {
    setShot(null);
    if (!task || !screenshotKey) return;
    let alive = true;
    let url: string | null = null;
    if (typeof api.taskScreenshot === "function") {
      api
        .taskScreenshot(task.id)
        .then((blob) => {
          if (!alive) return;
          url = URL.createObjectURL(blob);
          setShot(url);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // The screenshot changes only when the task does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenshotKey]);

  if (!task) {
    return (
      <div className="task-panel">
        <button type="button" onClick={onRequest} disabled={busy}>
          {busy ? "Starting the agent..." : "Let the agent fill this form"}
        </button>
      </div>
    );
  }

  const waiting = ["queued", "running", "approved", "submitting"].includes(task.status);
  return (
    <div className="task-panel">
      <p className={`task-head${waiting ? " task-live" : ""}`}>
        <StatusBadge status={task.status} />
        {waiting && (
          <>
            <span className="hint">The agent is working on it. This updates on its own.</span>
            <span className="scan-dot" aria-hidden="true" />
          </>
        )}
      </p>
      {task.report?.reason && <p className="hint">{task.report.reason}</p>}
      {task.report?.filled?.length ? (
        <p className="hint">Filled {task.report.filled.length} field(s): {task.report.filled.map((f) => f.field).slice(0, 6).join(", ")}.</p>
      ) : null}
      {task.report?.skipped?.length ? (
        <details>
          <summary>{task.report.skipped.length} thing(s) need you</summary>
          <ul>
            {task.report.skipped.map((item, i) => (
              <li key={`${item.field}-${i}`}>
                <b>{item.field}</b>: {item.reason}
                {item.question ? ` (asked: ${item.question})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {task.report?.trace?.length ? (
        <details>
          <summary>What the agent did</summary>
          <ol className="trace">
            {task.report.trace.map((step, i) => (
              <li key={i}>
                {step.action}
                {step.why ? `: ${step.why}` : ""}
                {step.result ? ` (${step.result})` : ""}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {shot && <img className="task-shot" src={shot} alt="The page where the agent stopped" />}
      {task.report?.url && (
        <p className="hint"><a href={task.report.url} target="_blank" rel="noreferrer">Open the page it ended on</a></p>
      )}
      {task.status === "filled" && (
        <div className="two actions">
          <button type="button" className="yes" onClick={() => onAction("approve")} disabled={busy}>Approve and submit</button>
          <button type="button" className="no" onClick={() => onAction("skip")} disabled={busy}>Skip</button>
        </div>
      )}
      {(task.status === "blocked" || task.status === "failed") && (
        <div className="two actions">
          <button type="button" onClick={() => onAction("retry")} disabled={busy}>Try again</button>
          <button type="button" onClick={() => onAction("skip")} disabled={busy}>Clear</button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const session = authClient.useSession();

  if (session.isPending) {
    return (
      <div className="page-load">
        <h2>Checking your session</h2>
        <Loader size={28} />
      </div>
    );
  }

  if (!session.data) return <AuthScreen />;
  return <Scout />;
}
