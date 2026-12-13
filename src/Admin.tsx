// Admin console. The API refuses every call unless the signed-in user is in admins.
import { useEffect, useState } from "react";
import { api, type AdminOverview, type AdminUser, type AuditEntry, type FounderMetrics } from "./api";

const short = (id: string | null) => (id ? id.slice(0, 8) : "none");
const when = (iso: string) => new Date(iso).toLocaleString();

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

export default function Admin() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [metrics, setMetrics] = useState<FounderMetrics | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = async (search = query) => {
    setError("");
    try {
      const [o, u, a, m] = await Promise.all([api.adminOverview(), api.adminUsers(search), api.adminAudit(), api.adminMetrics()]);
      setOverview(o);
      setUsers(u.users);
      setAudit(a.entries);
      setMetrics(m.metrics);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Admin data could not be loaded.");
    }
  };

  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pause = async (user: AdminUser) => {
    setBusy(user.user_id);
    setError("");
    try {
      await api.adminPauseUser(user.user_id, !user.paused);
      setUsers((all) => all.map((u) => (u.user_id === user.user_id ? { ...u, paused: !user.paused } : u)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That user could not be changed.");
    } finally {
      setBusy("");
    }
  };

  const retry = async (jobId: string) => {
    setBusy(jobId);
    setError("");
    try {
      await api.adminRetryJob(jobId);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That job could not be retried.");
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="card">
        <div className="card-head"><div><h2>Founder metrics</h2><p className="hint">The numbers to watch first.</p></div></div>
        {metrics ? (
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
            <div className="chips">
              {Object.entries(metrics.queue).length === 0 && <span className="hint">Queue is empty.</span>}
              {Object.entries(metrics.queue).map(([status, count]) => (
                <span className="chip" key={status}>{status}: {count}</span>
              ))}
            </div>
          </>
        ) : (
          <p className="hint">Loading...</p>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Overview</h2>
            <p className="hint">Queue health and what needs attention.</p>
          </div>
        </div>
        {overview ? (
          <>
            <div className="admin-stats">
              <span><b>{overview.users}</b> users</span>
              <span><b>{overview.active_plans}</b> active plans</span>
              <span><b>{overview.stuck_tasks}</b> stuck forms</span>
              <span><b>{overview.open_questions}</b> open questions</span>
            </div>
            <div className="chips">
              {Object.entries(overview.depth).length === 0 && <span className="hint">Queue is empty.</span>}
              {Object.entries(overview.depth).map(([status, count]) => (
                <span className="chip" key={status}>{status}: {count}</span>
              ))}
            </div>
          </>
        ) : (
          <p className="hint">Loading...</p>
        )}
      </section>

      <section className="card">
        <div className="card-head"><div><h2>Users</h2><p className="hint">Pause stops scans and sends for that account.</p></div></div>
        <div className="add">
          <input
            aria-label="Search users"
            placeholder="Search by email or name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void load()}
          />
          <button type="button" onClick={() => void load()}>Search</button>
        </div>
        <div className="list">
          {users.map((user) => (
            <div className="channel-row" key={user.user_id}>
              <div>
                <b>{user.full_name || user.email}</b>
                <p className="hint">{user.email} · {user.plan_id} · {user.onboarding_state}{user.paused ? " · paused" : ""}</p>
              </div>
              <button type="button" className="link" disabled={busy === user.user_id} onClick={() => void pause(user)}>
                {user.paused ? "Resume" : "Pause"}
              </button>
            </div>
          ))}
          {users.length === 0 && <p className="hint">No users match.</p>}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><div><h2>Recent jobs</h2><p className="hint">Retry a job that failed for good.</p></div></div>
        <div className="list">
          {(overview?.jobs ?? []).map((job) => (
            <div className="channel-row" key={job.id}>
              <div>
                <b>{job.kind} · {job.status}</b>
                <p className="hint">user {short(job.user_id)} · attempt {job.attempts} · {when(job.created_at)}{job.last_error ? ` · ${job.last_error.slice(0, 100)}` : ""}</p>
              </div>
              {(job.status === "failed" || job.status === "dead") && (
                <button type="button" className="link" disabled={busy === job.id} onClick={() => void retry(job.id)}>Retry</button>
              )}
            </div>
          ))}
          {(overview?.jobs ?? []).length === 0 && <p className="hint">No jobs yet.</p>}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><div><h2>Audit log</h2><p className="hint">Admin actions are recorded here.</p></div></div>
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
    </>
  );
}
