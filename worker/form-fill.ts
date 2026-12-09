// Fills simple application forms. It never bypasses a login or CAPTCHA,
// and it never submits unless the caller explicitly allows it.
import { existsSync } from "node:fs";
import { chromium, type Locator } from "playwright-core";
import type { Preferences } from "../src/types";

export interface FormDraft {
  coverLetter: string;
}

export interface FillResult {
  status: "filled" | "blocked" | "email";
  reason?: string;
  url: string;
  email?: string;
  filled: { field: string; value: string }[];
  skipped: { field: string; reason: string }[];
  submitted: boolean;
  pageText?: string;
  screenshot?: Buffer;
}

const CHROME = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
];

async function launch() {
  const executablePath = CHROME.find((p) => existsSync(p));
  return chromium.launch({ headless: true, executablePath });
}

/** A readable description of one field, from its label, name, id and placeholder. */
async function describe(field: Locator): Promise<{ text: string; type: string; tag: string }> {
  return field.evaluate((el) => {
    const element = el as HTMLInputElement;
    const id = element.id;
    const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent : "";
    const wrapped = element.closest("label")?.textContent;
    return {
      text: [
        element.getAttribute("name"),
        element.id,
        element.getAttribute("placeholder"),
        element.getAttribute("aria-label"),
        element.getAttribute("autocomplete"),
        label,
        wrapped,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim(),
      type: (element.getAttribute("type") ?? element.tagName).toLowerCase(),
      tag: element.tagName.toLowerCase(),
    };
  });
}

function valueFor(
  desc: { text: string; type: string; tag: string },
  prefs: Preferences,
  draft: FormDraft,
): { value?: string; file?: boolean; reason?: string } {
  const t = desc.text;
  const has = (pattern: RegExp) => pattern.test(t);
  const name = prefs.fullName.trim();
  const parts = name.split(/\s+/);
  const first = parts[0] ?? "";
  const last = parts.slice(1).join(" ");

  if (desc.tag === "input" && desc.type === "file") {
    if (has(/cv|resume|curriculum|upload.*(pdf|document)/)) return { file: true };
    return { reason: "File field that is not for a CV" };
  }
  if (desc.type === "email" || has(/\bemail\b|e-mail/)) return { value: prefs.email };
  if (desc.type === "tel" || has(/phone|mobile|whatsapp|telephone|\btel\b/)) return { value: prefs.phone };
  if (has(/first.?name|given.?name/)) return { value: first };
  if (has(/last.?name|surname|family.?name/)) return { value: last };
  if (has(/full.?name|your.?name|\bname\b/)) return { value: name };
  if (has(/linkedin/)) return { value: prefs.linkedin };
  if (has(/github/)) return { value: prefs.github };
  if (has(/portfolio|website|personal.?site/)) return { value: prefs.portfolio };
  if (has(/cover.?letter|message|why.*(you|apply|join)|motivation|additional/)) return { value: draft.coverLetter };
  if (has(/expected.?salary|salary.?expectation/)) return { value: prefs.expectedSalary };
  if (has(/years.*experience|experience.*years/)) return { value: prefs.yearsExperience };
  if (has(/qualification|degree|education/)) return { value: prefs.qualification };
  if (has(/availability|start.?date|when.*start/)) return { value: prefs.availability };
  if (has(/certification/)) return { value: prefs.certifications };
  return { reason: "No safe answer known" };
}

const APPLY_TEXT = /apply/i;

const BAD_EMAIL = /example\.com|sentry|wixpress|domain\.com|yourdomain|email\.com|@2x|\.png|\.jpg|\.webp/i;
const BOARD_DOMAIN = /(^|\.)(myjobmag|hotnigerianjobs|jobberman|indeed|linkedin|glassdoor)\.com$/i;

function findEmail(html: string, pageUrl: string): string | null {
  let pageHost = "";
  try {
    pageHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    // No usable page URL.
  }
  const decoded = html.replace(/<[^>]+>/g, " ");
  const mailto = [...html.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const plain = [...decoded.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map((m) => m[0]);
  return (
    [...new Set([...mailto, ...plain].map((e) => e.trim().toLowerCase()))]
      .filter((e) => !BAD_EMAIL.test(e))
      .find((e) => {
        const domain = e.split("@")[1] ?? "";
        const ownPage = pageHost && (domain === pageHost || domain.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${domain}`));
        return !ownPage && !BOARD_DOMAIN.test(domain);
      }) ?? null
  );
}

/** True when the page tells the applicant to email the application. */
function isEmailApplication(body: string, email: string): boolean {
  const at = body.toLowerCase().indexOf(email.toLowerCase());
  if (at < 0) return false;
  const near = body.slice(Math.max(0, at - 180), at + 180).toLowerCase();
  return /send|submit|forward|email|apply/.test(near) && /application|\bcv\b|resume|curriculum/.test(near);
}

export async function fillApplicationForm(input: {
  url: string;
  prefs: Preferences;
  draft: FormDraft;
  cvPath?: string;
  allowSubmit?: boolean;
}): Promise<FillResult> {
  const browser = await launch();
  const page = await browser.newPage();
  const result: FillResult = { status: "filled", url: input.url, filled: [], skipped: [], submitted: false };
  try {
    await page.goto(input.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    let work = page;

    const pageHtml = async (): Promise<string> => {
      for (let i = 0; i < 3; i++) {
        try {
          return await work.content();
        } catch {
          await work.waitForLoadState("domcontentloaded").catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
      }
      return "";
    };

    const checkPage = async (): Promise<string | null> => {
      const html = await pageHtml();
      const body = await work.locator("body").innerText().catch(() => "");
      const captcha =
        /recaptcha|hcaptcha|cf-turnstile|g-recaptcha|are you (a )?human|verify you are human/i.test(html) ||
        (await work.locator('iframe[src*="captcha"], iframe[title*="captcha" i]').count()) > 0;
      const password = await work.locator('input[type="password"]:visible').count();
      if (captcha) return "The page has a CAPTCHA. I will not bypass it.";
      if (password > 0 || /sign in to (apply|continue)|log ?in to (apply|continue)/i.test(body)) {
        return "The page wants a login. I will not bypass it.";
      }
      return null;
    };

    const readEmailPath = async (): Promise<string | null> => {
      const html = await pageHtml();
      const body = await work.locator("body").innerText().catch(() => "");
      const email = findEmail(html, work.url());
      return email && isEmailApplication(body, email) ? email : null;
    };

    let obstacle = await checkPage();
    if (obstacle) {
      result.status = "blocked";
      result.reason = obstacle;
      return result;
    }

    const emailPath = await readEmailPath();
    if (emailPath) {
      result.status = "email";
      result.email = emailPath;
      result.reason = "This listing asks for an email application.";
      result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
      return result;
    }

    /** Fills every field it understands, across the page and any iframes. */
    const fillFields = async () => {
      const filled: { field: string; value: string }[] = [];
      const skipped: { field: string; reason: string }[] = [];
      for (const frame of work.frames()) {
        try {
        const fields = frame.locator("input, textarea, select");
        const count = await fields.count();
        for (let i = 0; i < count; i++) {
          const field = fields.nth(i);
          if (!(await field.isVisible().catch(() => false))) continue;
          const desc = await describe(field);
          if (["hidden", "submit", "button", "checkbox", "radio", "search"].includes(desc.type)) continue;
          const wanted = valueFor(desc, input.prefs, input.draft);
          const label = desc.text.slice(0, 60) || `field ${i + 1}`;
          if (wanted.file) {
            if (!input.cvPath) {
              skipped.push({ field: label, reason: "No CV file available" });
              continue;
            }
            await field.setInputFiles(input.cvPath);
            filled.push({ field: label, value: "CV attached" });
            continue;
          }
          if (!wanted.value) {
            if (wanted.reason !== "No safe answer known") skipped.push({ field: label, reason: wanted.reason ?? "No answer" });
            continue;
          }
          try {
            if (desc.tag === "select") {
              const options = await field.locator("option").allTextContents();
              const match = options.find((o) => o.trim().toLowerCase() === wanted.value!.toLowerCase());
              if (!match) {
                skipped.push({ field: label, reason: "No matching option" });
                continue;
              }
              await field.selectOption({ label: match.trim() });
            } else {
              await field.fill(wanted.value);
            }
            filled.push({ field: label, value: wanted.value.slice(0, 60) });
          } catch (error) {
            skipped.push({ field: label, reason: error instanceof Error ? error.message.slice(0, 80) : "Could not fill" });
          }
        }
        } catch {
          continue;
        }
      }
      return { filled, skipped };
    };

    const hasStrongField = async () => {
      if ((await work.locator('input[type="file"]').count()) > 0) return true;
      if ((await work.locator("textarea").count()) > 0) return true;
      return (await work.locator('input[name*="cover" i], input[id*="cover" i], input[placeholder*="cover" i], input[name*="message" i]').count()) > 0;
    };
    const looksLikeAccountPage = async () => {
      if (/recruiter|employer|dashboard|login|signin|sign-in|register/i.test(work.url())) return true;
      const headings = (await work.locator("h1, h2").allTextContents().catch(() => [])).join(" ").toLowerCase();
      return /recruiter|employer|dashboard|post a job|sign in|create an account/.test(headings);
    };

    if (await looksLikeAccountPage()) {
      result.status = "blocked";
      result.reason = "That page is an account or dashboard page, not an application form.";
      result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
      return result;
    }

    let followedApply = false;
    let outcome = (await hasStrongField()) ? await fillFields() : { filled: [], skipped: [] };

    // Nothing fillable means we are probably on a listing page. Follow its Apply control once.
    if (outcome.filled.length === 0) {
      let apply: Locator | null = null;
      for (const frame of work.frames()) {
        const candidate = frame
          .getByRole("link", { name: APPLY_TEXT })
          .or(frame.getByRole("button", { name: APPLY_TEXT }))
          .first();
        if ((await candidate.count()) > 0) {
          apply = candidate;
          break;
        }
      }
      if (apply) {
        followedApply = true;
        const popupPromise = work.context().waitForEvent("page", { timeout: 2500 }).catch(() => null);
        await apply.click().catch(() => {});
        const popup = await popupPromise;
        work = popup ?? work;
        await work.waitForLoadState("domcontentloaded").catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 1500));
        obstacle = await checkPage();
        if (obstacle) {
          result.status = "blocked";
          result.reason = obstacle;
          return result;
        }
        const afterApplyEmail = await readEmailPath();
        if (afterApplyEmail) {
          result.status = "email";
          result.email = afterApplyEmail;
          result.reason = "This listing asks for an email application.";
          result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
          return result;
        }
        if (await looksLikeAccountPage()) {
          result.status = "blocked";
          result.reason = "That page is an account or dashboard page, not an application form.";
          result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
          return result;
        }
        outcome = await fillFields();
      }
    }

    result.filled = outcome.filled;
    result.skipped = outcome.skipped;
    result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);

    if (outcome.filled.length === 0) {
      result.status = "blocked";
      result.reason = followedApply ? "I followed Apply but found no form I can fill." : "I could not find a form I can fill on that page.";
      return result;
    }

    result.screenshot = await work.screenshot({ fullPage: true }).catch(() => undefined);

    if (input.allowSubmit) {
      const submit = work.locator('button[type="submit"], input[type="submit"]').first();
      if ((await submit.count()) > 0) {
        await submit.click();
        await work.waitForLoadState("domcontentloaded");
        result.submitted = true;
        result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
      }
    }
    return result;
  } finally {
    await browser.close();
  }
}
