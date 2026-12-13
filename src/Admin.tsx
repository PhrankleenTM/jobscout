// Admin console. One section at a time, and every change is audited by the API.
import { useEffect, useState } from "react";
import {
  api,
  type AdminOverview,
  type AdminPlan,
  type AdminSource,
  type AdminUser,
  type AuditEntry,
  type FounderMetrics,
} from "./api";
import Loader from "./Loader";

const short = (id: string | null) => (id ? id.slice(0, 8) : "none");
const when = (iso: string) => new Date(iso).toLocaleString();

const LIMIT_FIELDS: [string, string][] = [
  ["scansPerDay", "Scans a day"],
  ["applicationsPerMonth", "Applications a month"],
  ["aiCallsPerHour", "AI calls an hour"],
  ["browserMinutesPerDay", "Browser minutes a day"],
  ["emailsPerDay", "Emails a day"],
];

const METRICS: [string, Exclude<keyof FounderMetrics, "queue" | "jobsByDay" | "sentByDay">][] = [
  ["Users", "users"],
  ["Active plans", "activePlans"],
  ["Pro", "proUsers"],
  ["Jobs", "jobs"],
  ["Shortlisted", "shortlisted"],
  ["Applications", "applications"],
  ["Sent", "sent"],
  ["Replied", "replied"],
  ["Interviews", "interviews"],
  ["Offers", "offers"],
  ["Open questions", "openQuestions"],
  ["AI calls today", "aiCallsToday"],
  ["Emails 30d", "emails30d"],
];

type Section = "overview" | "users" | "plans" | "sources" | "queue" | "audit";

const SECTIONS: { id: Section; label: string; hint: string }[] = [
  { id: "overview", label: "Overview", hint: "Founder metrics and account totals." },
  { id: "users", label: "Users", hint: "Search accounts, change plans, pause or change access." },
  { id: "plans", label: "Plans", hint: "Price and limits for each plan." },
  { id: "sources", label: "Sources", hint: "Which job sources the scout may read." },
  { id: "queue", label: "Queue", hint: "Background jobs and retries." },
  { id: "audit", label: "Audit", hint: "What admins changed, and when." },
];

function MiniBars({ title, rows }: { title: string; rows: { day: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((row) => row.n));
  return (
    <div>
      <p className="label">{title}</p>
      {rows.length === 0 && <p className="hint">Nothing yet.</p>}
      {rows.map((row) => (
        <div className="bar-row" key={row.day}>
          <span>{row.day}</span>
          <div className="bar"><div style={{ width: `${Math.round((row.n / max) * 100)}%` }} /></div>
          <b>{row.n}</b>
        </div>
      ))}
    </div>
  );
}

export default function Admin() {
  const [section, setSection] = useState<Section>("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [metrics, setMetrics] = useState<FounderMetrics | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [sources, setSources] = useState<AdminSource[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { price: string; limits: Record<string, string> }>>({});
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = async (search = query) => {
    setError("");
    try {
      const [o, u, a, m, p, s] = await Promise.all([
        api.adminOverview(),
        api.adminUsers(search),
        api.adminAudit(),
        api.adminMetrics(),
        api.adminPlans(),
        api.adminSources(),
      ]);
      setOverview(o);
      setUsers(u.users);
      setAudit(a.entries);
      setMetrics(m.metrics);
      setPlans(p.plans);
      setSources(s.sources);
      setDrafts(
        Object.fromEntries(
          p.plans.map((plan) => [
            plan.id,
            {
              price: String(plan.price_naira),
              limits: Object.fromEntries(LIMIT_FIELDS.map(([key]) => [key, String(plan.limits[key] ?? 0)])),
            },
          ]),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Admin data could not be loaded.");
    }
  };

  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async (key: string, fn: () => Promise<unknown>, reload = true) => {
    setBusy(key);
    setError("");
    try {
      await fn();
      if (reload) await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That action failed.");
    } finally {
      setBusy("");
    }
  };

  const pause = (user: AdminUser) => act(`pause:${user.user_id}`, () => api.adminPauseUser(user.user_id, !user.paused));
  const retry = (jobId: string) => act(`retry:${jobId}`, () => api.adminRetryJob(jobId));

  const savePlan = (plan: AdminPlan) => {
    const draft = drafts[plan.id];
    if (!draft) return;
    const limits: Record<string, number> = {};
    for (const [key] of LIMIT_FIELDS) limits[key] = Number(draft.limits[key] ?? 0);
    void act(`plan:${plan.id}`, () => api.adminSavePlan(plan.id, { priceNaira: Number(draft.price), limits }));
  };

  const current = SECTIONS.find((item) => item.id === section)!;

  return (
    <>
      <div className="admin-nav" role="tablist" aria-label="Admin sections">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="hint admin-hint">{current.hint}</p>
      {error && <p className="error" role="alert">{error}</p>}

      {section === "overview" && (
        <section className="card">
          <div className="card-head"><div><h2>Overview</h2><p className="hint">The numbers to watch first.</p></div></div>
          {metrics && (
            <>
              <div className="metric-grid">
                {METRICS.map(([label, key]) => (
                  <div className="metric" key={key}><b>{metrics[key]}</b><span>{label}</span></div>
                ))}
              </div>
              <div className="two">
                <MiniBars title="Jobs found, 14 days" rows={metrics.jobsByDay} />
                <MiniBars title="Applications sent, 14 days" rows={metrics.sentByDay} />
              </div>
            </>
          )}
          {overview && (
            <div className="admin-stats">
              <span><b>{overview.users}</b> users</span>
              <span><b>{overview.active_plans}</b> active plans</span>
              <span><b>{overview.open_questions}</b> open questions</span>
            </div>
          )}
        </section>
      )}

      {section === "users" && (
        <section className="card">
          <div className="card-head"><div><h2>Users</h2><p className="hint">Changes take effect immediately.</p></div></div>
          <div className="add">
            <input aria-label="Search users" placeholder="Search by email or name" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void load()} />
            <button type="button" onClick={() => void load()}>Search</button>
          </div>
          <div className="list">
            {users.map((user) => (
              <div className="admin-row" key={user.user_id}>
                <div className="admin-row-main">
                  <b>{user.full_name || user.email}</b>
                  <p className="hint">{user.email} · signed up {when(user.created_at)}{user.paused ? " · paused" : ""}</p>
                </div>
                <div className="admin-row-controls">
                  <label className="mini-field">
                    <span>Plan</span>
                    <select value={user.plan_id} disabled={busy === `plan:${user.user_id}`} onChange={(e) => void act(`plan:${user.user_id}`, () => api.adminSetUserPlan(user.user_id, e.target.value))}>
                      {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
                    </select>
                  </label>
                  <label className="mini-field">
                    <span>Access</span>
                    <select value={user.scope ?? "none"} disabled={busy === `scope:${user.user_id}`} onChange={(e) => void act(`scope:${user.user_id}`, () => api.adminSetUserScope(user.user_id, e.target.value as "full" | "admin_only"))}>
                      <option value="none">Applicant</option>
                      <option value="full">Admin</option>
                      <option value="admin_only">Admin only</option>
                    </select>
                  </label>
                  <button type="button" className="link" disabled={busy === `pause:${user.user_id}`} onClick={() => void pause(user)}>
                    {user.paused ? "Resume" : "Pause"}
                  </button>
                </div>
              </div>
            ))}
            {users.length === 0 && <p className="hint">No users match.</p>}
          </div>
        </section>
      )}

      {section === "plans" && (
        <section className="card">
          <div className="card-head"><div><h2>Plans</h2><p className="hint">Limits are checked by the API and the worker.</p></div></div>
          <div className="plan-grid">
            {plans.map((plan) => {
              const draft = drafts[plan.id];
              return (
                <div className="plan-card" key={plan.id}>
                  <div className="row"><h3>{plan.name}</h3><span className="status tone-accent">{plan.id}</span></div>
                  <label className="field" htmlFor={`price-${plan.id}`}>
                    <span className="label">Price (₦ a month)</span>
                    <input id={`price-${plan.id}`} inputMode="numeric" value={draft?.price ?? ""} onChange={(e) => setDrafts((all) => ({ ...all, [plan.id]: { ...all[plan.id], price: e.target.value } }))} />
                  </label>
                  <div className="two">
                    {LIMIT_FIELDS.map(([key, label]) => (
                      <label className="field" key={key} htmlFor={`${plan.id}-${key}`}>
                        <span className="label">{label}</span>
                        <input
                          id={`${plan.id}-${key}`}
                          inputMode="numeric"
                          value={draft?.limits[key] ?? ""}
                          onChange={(e) =>
                            setDrafts((all) => ({ ...all, [plan.id]: { ...all[plan.id], limits: { ...all[plan.id].limits, [key]: e.target.value } } }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button type="button" className="primary" disabled={busy === `plan:${plan.id}`} onClick={() => savePlan(plan)}>
                    {busy === `plan:${plan.id}` ? <span className="btn-busy" aria-busy="true"><Loader size={13} />Saving...</span> : "Save plan"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {section === "sources" && (
        <section className="card">
          <div className="card-head"><div><h2>Sources</h2><p className="hint">Turning one off stops every scan from reading it.</p></div></div>
          <div className="list">
            {sources.map((source) => (
              <label className="toggle" key={source.id}>
                <span>
                  <b>{source.name}</b>
                  <small>{source.kind} · {source.notes || "No notes"}</small>
                </span>
                <input
                  type="checkbox"
                  checked={source.enabled}
                  disabled={busy === `source:${source.id}`}
                  onChange={(e) => void act(`source:${source.id}`, () => api.adminSetSource(source.id, e.target.checked))}
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {section === "queue" && (
        <section className="card">
          <div className="card-head"><div><h2>Queue</h2><p className="hint">Retry a job that failed for good.</p></div></div>
          <div className="chips">
            {Object.entries(overview?.depth ?? {}).map(([status, count]) => <span className="chip" key={status}>{status}: {count}</span>)}
            {Object.keys(overview?.depth ?? {}).length === 0 && <span className="hint">Queue is empty.</span>}
          </div>
          <div className="list">
            {(overview?.jobs ?? []).map((job) => (
              <div className="channel-row" key={job.id}>
                <div>
                  <b>{job.kind} · {job.status}</b>
                  <p className="hint">user {short(job.user_id)} · attempt {job.attempts} · {when(job.created_at)}{job.last_error ? ` · ${job.last_error.slice(0, 100)}` : ""}</p>
                </div>
                {(job.status === "failed" || job.status === "dead") && (
                  <button type="button" className="link" disabled={busy === `retry:${job.id}`} onClick={() => void retry(job.id)}>
                    {busy === `retry:${job.id}` ? "Retrying..." : "Retry"}
                  </button>
                )}
              </div>
            ))}
            {(overview?.jobs ?? []).length === 0 && <p className="hint">No jobs yet.</p>}
          </div>
        </section>
      )}

      {section === "audit" && (
        <section className="card">
          <div className="card-head"><div><h2>Audit log</h2><p className="hint">Every admin action is recorded.</p></div></div>
          <div className="list">
            {audit.map((entry) => (
              <div key={entry.id}>
                <b>{entry.action}</b>
                <p className="hint">{when(entry.created_at)} · actor {short(entry.actor_id)} · user {short(entry.user_id)}</p>
              </div>
            ))}
            {audit.length === 0 && <p className="hint">Nothing recorded yet.</p>}
          </div>
        </section>
      )}
    </>
  );
}
