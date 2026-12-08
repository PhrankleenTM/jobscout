import fs from "node:fs";
import { Pool } from "pg";

process.loadEnvFile(".env.local");
const APP = "https://jobscout-eight-nu.vercel.app";
const AUTH = `${APP}/neon-auth`;
const MY_EMAIL = "franklyneziofor2020@gmail.com";
const email = `auto-${Date.now()}@example.com`;
const password = "Test-" + Math.random().toString(36).slice(2) + "Aa1";

const up = await fetch(`${AUTH}/sign-up/email`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: APP },
  body: JSON.stringify({ email, password, name: "Auto Send Test" }),
});
const user = (await up.json()).user;

const file = fs.readdirSync("out").find((f) => f.endsWith(".json"));
const { draft } = JSON.parse(fs.readFileSync(`out/${file}`, "utf8"));
const cv = { ...draft.cv, truth: { supported: true, problems: [] } };

const prefs = {
  roles: ["Customer service"], levels: ["Entry level"], jobTypes: ["Full-time"], workModes: ["Remote"],
  locations: ["Lagos"], minSalary: "", keepUnlistedSalary: true, maxAgeDays: 14, blockedCompanies: [], blockedWords: [],
  fullName: "Test Applicant", email: MY_EMAIL, phone: "08000000000", portfolio: "", github: "", linkedin: "",
  qualification: "BSc", certifications: "", yearsExperience: "2", availability: "Immediately", expectedSalary: "",
  relocate: false, baseCv: "Test CV", cvName: "Test CV.pdf", cvPages: 2, hideEmployers: [], writingRules: "", tone: "Warm and direct",
  sources: [], minScore: 70, dailyCap: 10, autoSend: true,
};

const pool = new Pool({ connectionString: process.env.APP_DATABASE_URL, max: 1 });
const db = await pool.connect();
await db.query("begin");
await db.query("select set_config('app.user_id', $1, true)", [user.id]);
await db.query("insert into preferences (user_id, data) values ($1, $2::jsonb)", [user.id, JSON.stringify(prefs)]);
await db.query("insert into settings (user_id, test_mode, test_email, auto_send_enabled, approvals_count) values ($1, true, $2, true, 20)", [user.id, MY_EMAIL]);
const job = await db.query(
  `insert into jobs (user_id, source, source_url, title, company, location, work_mode, description, fingerprint, status, score, posted_at)
   values ($1, 'Test', 'https://example.com/auto', 'Customer Service Representative', 'Test Company', 'Lagos', 'Remote', 'A real test advert', 'auto-send-test', 'shortlisted', 85, current_date) returning id`,
  [user.id],
);
const app = await db.query(
  `insert into applications (user_id, job_id, cv, cover_letter, email_to, email_subject, email_body, status, approved_at)
   values ($1, $2, $3::jsonb, $4, $5, $6, $7, 'approved', now()) returning id`,
  [user.id, job.rows[0].id, JSON.stringify(cv), draft.coverLetter, "jobs@example.com", draft.emailSubject, draft.emailBody],
);
await db.query("commit");
db.release();
await pool.end();
console.log("USER_ID=" + user.id);
console.log("APP_ID=" + app.rows[0].id);
