// Fills simple application forms. It never bypasses a login or CAPTCHA,
// and it never submits unless the caller explicitly allows it.
import { existsSync } from "node:fs";
import { chromium, type Locator } from "playwright-core";
import { classifyApplyLink } from "../functions/api/lib/apply-kind";
import { answerMatchesOption, findSavedAnswer, type SavedAnswer } from "../functions/api/lib/answers";
import type { Preferences } from "../src/types";

export interface FormDraft {
  coverLetter: string;
}

interface FieldDescription {
  text: string;
  question: string;
  title: string;
  option: string;
  options: string[];
  type: string;
  tag: string;
  accept: string;
  inCookie: boolean;
  inChrome: boolean;
  inForm: boolean;
}

export interface FillStep {
  at: string;
  url?: string;
  action: string;
  why?: string;
  result?: string;
}

export interface FillResult {
  status: "filled" | "blocked" | "email";
  reason?: string;
  url: string;
  email?: string;
  filled: { field: string; value: string }[];
  skipped: { field: string; reason: string; question?: string; kind?: "text" | "choice"; options?: string[] }[];
  submitted: boolean;
  pageText?: string;
  screenshot?: Buffer;
  trace?: FillStep[];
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
async function describe(field: Locator): Promise<FieldDescription> {
  return field.evaluate((el) => {
    const element = el as HTMLInputElement;
    const id = element.id;
    const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent : "";
    const wrapped = element.closest("label")?.textContent;
    const group = element.closest('[role="radiogroup"], fieldset');
    const labelledIds = (group?.getAttribute("aria-labelledby") ?? "").split(/\s+/);
    let labelledBy = "";
    for (const part of labelledIds) {
      if (part) labelledBy += ` ${document.getElementById(part)?.textContent ?? ""}`;
    }
    const legend = group?.querySelector("legend")?.textContent ?? "";
    const groupLabel = group?.getAttribute("aria-label") ?? "";
    const type = (element.getAttribute("type") ?? element.getAttribute("role") ?? element.tagName).toLowerCase();
    const choice = type === "radio" || type === "checkbox";
    const candidates = [wrapped, label, element.getAttribute("aria-label"), element.value];
    let optionText = "";
    for (const candidate of candidates) {
      if (candidate && candidate.trim()) {
        optionText = candidate;
        break;
      }
    }
    const questionText = [labelledBy, legend, groupLabel].join(" ").replace(/\s+/g, " ").trim();
    const own = [label, wrapped, element.getAttribute("aria-label"), element.getAttribute("placeholder")]
      .map((value) => (value ?? "").replace(/\s+/g, " ").trim())
      .find(Boolean) ?? "";
    const title = (choice ? questionText || own : own || questionText) || (element.getAttribute("name") ?? "").trim() || id;
    const options: string[] = [];
    if (choice) {
      const scope = group ?? element.parentElement;
      const peers = scope?.querySelectorAll('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"]') ?? [];
      for (const peer of Array.from(peers) as HTMLInputElement[]) {
        const peerLabel = peer.id ? document.querySelector(`label[for="${CSS.escape(peer.id)}"]`)?.textContent : "";
        const peerWrapped = peer.closest("label")?.textContent;
        const peerValue = peer.value && !/^(on|off)$/i.test(peer.value) ? peer.value : "";
        const text = [peerWrapped, peerLabel, peer.getAttribute("aria-label"), peerValue]
          .map((value) => (value ?? "").replace(/\s+/g, " ").trim())
          .find(Boolean) ?? "";
        if (text && !options.includes(text)) options.push(text);
      }
    }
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
      question: questionText.toLowerCase(),
      title,
      option: optionText.toLowerCase().replace(/\s+/g, " ").trim(),
      options,
      type,
      tag: element.tagName.toLowerCase(),
      accept: element.getAttribute("accept") ?? "",
      inCookie: !!element.closest(
        '[class*="cookie" i], [id*="cookie" i], [aria-label*="cookie" i], [data-testid*="cookie" i], [class*="consent-banner" i]',
      ),
      // Site navigation and search widgets are never application fields.
      inChrome: !!element.closest('header, nav, [role="navigation"], [role="search"], form[role="search"]'),
      inForm: !!element.closest("form"),
    };
  });
}

function plainText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * True when a choice option is an answer we can prove from preferences.
 * Returns null when the question needs the applicant, never a guess.
 */
function choiceFor(question: string, option: string, prefs: Preferences): boolean | null {
  const q = plainText(question);
  const o = plainText(option);
  if (!q || !o) return null;
  const yes = /^(yes|true|i do|i have)$/.test(o);
  const no = /^(no|false|i do not|i dont|none)$/.test(o);

  if (/relocat|willing to move/.test(q)) {
    if (yes) return prefs.relocate;
    if (no) return !prefs.relocate;
  }

  const availability = plainText(prefs.availability ?? "");
  if (/(start|available|availability)/.test(q) && availability) {
    if (o.includes(availability)) return true;
    if (/immediate/.test(availability)) {
      if (yes) return true;
      if (no) return false;
    }
  }

  if (/(year|years).*(experience)|experience.*(year|years)/.test(q)) {
    const years = (prefs.yearsExperience ?? "").match(/\d+(?:\.\d+)?/)?.[0];
    if (years && o.includes(years)) return true;
  }

  if (/(salary|pay|compensation)/.test(q) && /expect/.test(q)) {
    const amount = (prefs.expectedSalary ?? "").replace(/[^0-9]/g, "");
    if (amount && o.replace(/[^0-9]/g, "").includes(amount)) return true;
  }

  if (/(qualification|education|degree)/.test(q)) {
    const words = plainText(prefs.qualification ?? "")
      .split(" ")
      .filter((word) => word.length > 2);
    if (words.some((word) => o.includes(word))) return true;
  }

  if (/employment type|job type/.test(q)) {
    return (prefs.jobTypes ?? []).some((type) => o.includes(plainText(type))) ? true : null;
  }
  if (/work (mode|arrangement|setting)/.test(q)) {
    return (prefs.workModes ?? []).some((mode) => o.includes(plainText(mode))) ? true : null;
  }
  if (/(location|city|state|where.*based)/.test(q)) {
    return (prefs.locations ?? []).some((place) => o.includes(plainText(place))) ? true : null;
  }
  if (/(role|position)/.test(q)) {
    return (prefs.roles ?? []).some((role) => o.includes(plainText(role))) ? true : null;
  }
  if (/certification/.test(q)) {
    return (prefs.certifications ?? "")
      .split(/[,;]/)
      .map(plainText)
      .some((cert) => cert && o.includes(cert))
      ? true
      : null;
  }
  return null;
}

function valueFor(
  desc: FieldDescription,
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
    const accept = desc.accept.toLowerCase();
    // An image-only field is a photo, not a CV.
    if (accept && !/pdf|doc|word|odt|rtf|text/.test(accept)) return { reason: "File field that is not for a CV" };
    if (/pdf|doc|word|odt|rtf/.test(accept)) return { file: true };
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
  savedAnswers?: SavedAnswer[];
}): Promise<FillResult> {
  const early: FillResult = { status: "blocked", url: input.url, filled: [], skipped: [], submitted: false };
  const target = classifyApplyLink({ url: input.url });
  if (target.key === "board") {
    early.reason = `The application link is ${target.site ?? "a job board"}. Apply there yourself, then mark it applied.`;
    return early;
  }

  const browser = await launch();
  const page = await browser.newPage();
  const result: FillResult = { status: "filled", url: input.url, filled: [], skipped: [], submitted: false };
  const trace: FillStep[] = [];
  const note = (action: string, extra: Partial<FillStep> = {}) => {
    if (trace.length < 30) trace.push({ at: new Date().toISOString(), action, ...extra });
  };
  let work = page;
  try {
    await page.goto(input.url, { waitUntil: "domcontentloaded", timeout: 45_000 });

    const blockIfBoard = (): boolean => {
      let current = "";
      try {
        current = work.url();
      } catch {
        return false;
      }
      const landed = classifyApplyLink({ url: current });
      if (landed.key !== "board") return false;
      result.status = "blocked";
      result.reason = `Apply took me to ${landed.site ?? "a job board"}. Apply there yourself, then mark it applied.`;
      result.pageText = `Page: ${current}`;
      return true;
    };
    if (blockIfBoard()) return result;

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
      const body = await work.locator("body").innerText().catch(() => "");
      const password = await work.locator('input[type="password"]:visible').count();
      const signInUrl = /accounts\.google\.com|\/login|\/signin|\/sign-in|\/auth\//i.test(work.url());
      // Only phrases that ask for a login to apply. A navbar "Login or Register"
      // or "Sign in with Google" is not a wall.
      const asksToSignIn =
        /sign in to (apply|continue)|log ?in to (apply|continue)|login to apply|you must (be )?(logged|signed) in|create an account to apply|register to apply|to continue, sign in/i.test(
          body,
        );
      // A visible Apply control means the page is usable without signing in.
      const applyControl = await work
        .locator("a:visible, button:visible")
        .filter({ hasText: /apply|interested/i })
        .count();
      // A sign-in page also ships analytics strings like recaptcha, so check login first.
      if (password > 0 || signInUrl || (asksToSignIn && applyControl === 0)) {
        return "This site wants a login or a new account before applying. I will not do that. Apply yourself or use the email route.";
      }
      // An invisible reCAPTCHA badge is not a challenge. Only text or a real
      // hCaptcha/Turnstile widget counts.
      const captcha =
        /are you (a )?human|verify you are human|i'?m not a robot|complete the captcha|solve the captcha/i.test(body) ||
        (await work.locator('iframe[src*="hcaptcha"], iframe[src*="turnstile"]').filter({ visible: true }).count()) > 0;
      if (captcha) return "The page has a CAPTCHA. I will not bypass it.";
      return null;
    };

    const readEmailPath = async (): Promise<string | null> => {
      const html = await pageHtml();
      const body = await work.locator("body").innerText().catch(() => "");
      const email = findEmail(html, work.url());
      return email && isEmailApplication(body, email) ? email : null;
    };

    /** Fills every field it understands, across the page and any iframes. */
    const fillFields = async () => {
      const filled: { field: string; value: string }[] = [];
      const skipped: FillResult["skipped"] = [];
      const unanswered = new Set<string>();
      const chosenRadios = new Set<string>();
      for (const frame of work.frames()) {
        try {
        // When a real form exists, questions outside it are site widgets.
        const formVisible =
          (await frame.locator("form input:visible, form textarea:visible, form select:visible").count().catch(() => 0)) > 0;
        const fields = frame.locator('input, textarea, select, [role="radio"], [role="checkbox"]');
        const count = await fields.count();
        const saved = input.savedAnswers ?? [];
        for (let i = 0; i < count; i++) {
          const field = fields.nth(i);
          const desc = await describe(field);
          if (desc.inCookie || desc.inChrome) continue;
          const choice = desc.type === "radio" || desc.type === "checkbox";
          if (!(await field.isVisible().catch(() => false)) && !choice) continue;
          const label = (desc.title || desc.question || desc.text).slice(0, 60) || `field ${i + 1}`;
          const questionText = (desc.title || desc.question || desc.text).trim();

          if (choice) {
            const question = desc.question || desc.title || desc.text;
            let pick = choiceFor(question, desc.option, input.prefs);
            if (pick === null && questionText) {
              const stored = findSavedAnswer(saved, questionText);
              if (stored) {
                const fits = (desc.options.length ? desc.options : [desc.option]).some((option) => answerMatchesOption(stored, option));
                if (fits) pick = answerMatchesOption(stored, desc.option);
              }
            }
            if (pick === true) {
              if (desc.type === "radio" && chosenRadios.has(question)) continue;
              if (desc.type === "radio") chosenRadios.add(question);
              for (let s = skipped.length - 1; s >= 0; s--) {
                if (skipped[s].field === label && skipped[s].reason === "Needs your answer") skipped.splice(s, 1);
              }
              try {
                const checked =
                  desc.tag === "input"
                    ? await field.isChecked().catch(() => false)
                    : (await field.getAttribute("aria-checked").catch(() => null)) === "true";
                if (!checked) {
                  try {
                    await field.check({ force: true });
                  } catch {
                    await field.click({ force: true });
                  }
                }
                filled.push({ field: label, value: desc.option.slice(0, 60) || "Selected" });
              } catch (error) {
                skipped.push({ field: label, reason: error instanceof Error ? error.message.slice(0, 80) : "Could not select" });
              }
            } else if (pick === null && question && !unanswered.has(question)) {
              unanswered.add(question);
              if (!(formVisible && !desc.inForm)) {
                skipped.push({
                  field: label,
                  reason: "Needs your answer",
                  question: questionText || question,
                  kind: "choice",
                  options: desc.options,
                });
              }
            }
            continue;
          }

          if (["hidden", "submit", "button", "search"].includes(desc.type)) continue;
          let wanted = valueFor(desc, input.prefs, input.draft);
          if (!wanted.value && !wanted.file && questionText) {
            const stored = findSavedAnswer(saved, questionText);
            if (stored) wanted = { value: stored };
          }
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
            if (wanted.reason === "No safe answer known") {
              if (!(formVisible && !desc.inForm)) {
                skipped.push({ field: label, reason: "Needs your answer", question: questionText || label, kind: "text" });
              }
            } else if (wanted.reason) {
              skipped.push({ field: label, reason: wanted.reason });
            } else {
              skipped.push({ field: label, reason: "No answer" });
            }
            continue;
          }
          try {
            if (desc.tag === "select") {
              const options = await field.locator("option").allTextContents();
              const target = plainText(wanted.value);
              const match =
                options.find((o) => plainText(o) === target) ?? options.find((o) => target && plainText(o).includes(target));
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
      if ((await work.locator('input[name*="cover" i], input[id*="cover" i], input[placeholder*="cover" i], input[name*="message" i]').count()) > 0) return true;
      // A name and email pair is a real form, not a newsletter signup.
      const email = await work.locator('input[type="email"]:visible, input[name*="email" i]:visible').count();
      const name = await work
        .locator('input[name*="name" i]:visible, input[id*="name" i]:visible, input[autocomplete="name"]:visible')
        .count();
      return email > 0 && name > 0;
    };
    const looksLikeAccountPage = async () => {
      let path = "";
      try {
        path = new URL(work.url()).pathname;
      } catch {
        path = "";
      }
      // Only the path counts. A host like smartrecruiters.com must not match.
      if (/\/(employer|recruiter|dashboard|login|signin|sign-in|register)(\/|$)/i.test(path)) return true;
      // A password field is a real login wall. Navigation links are not.
      if ((await work.locator('input[type="password"]:visible').count()) > 0) return true;
      const body = (await work.locator("body").innerText().catch(() => "")).toLowerCase().replace(/\s+/g, " ");
      return /sign in to your (account|dashboard)|create an employer account|employer dashboard|recruiter dashboard/.test(body);
    };

    /** Clicks cookie and consent banners so their backdrop stops blocking Apply. */
    const dismissOverlays = async (): Promise<boolean> => {
      let dismissed = false;
      const labels = [
        /^accept all( cookies)?$/i,
        /^accept cookies$/i,
        /^allow all$/i,
        /^i agree$/i,
        /^agree and (close|continue)$/i,
        /^got it$/i,
        /^ok(ay)?$/i,
        /^close$/i,
        /^continue$/i,
      ];
      for (const frame of work.frames()) {
        for (const label of labels) {
          const button = frame.getByRole("button", { name: label }).filter({ visible: true }).first();
          if ((await button.count()) === 0) continue;
          const clicked = await button.click({ timeout: 1500 }).then(() => true).catch(() => false);
          if (clicked) {
            dismissed = true;
            break;
          }
        }
        if (dismissed) break;
      }
      // A leftover backdrop is the usual cause of a click that "works" but does nothing.
      await work
        .evaluate(() => {
          for (const node of Array.from(
            document.querySelectorAll<HTMLElement>('[data-ui="backdrop"], .styles__backdrop, [class*="backdrop"]'),
          )) {
            node.style.pointerEvents = "none";
          }
        })
        .catch(() => {});
      if (dismissed) await new Promise((resolve) => setTimeout(resolve, 600));
      return dismissed;
    };

    const findApplyControl = async (): Promise<Locator | null> => {
      for (const frame of work.frames()) {
        const candidates = frame.locator("a[href], button");
        const count = Math.min(await candidates.count(), 300);
        let best: Locator | null = null;
        let bestScore = 0;
        for (let i = 0; i < count; i++) {
          const candidate = candidates.nth(i);
          if (!(await candidate.isVisible().catch(() => false))) continue;
          const text = (await candidate.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
          const href = await candidate.getAttribute("href").catch(() => null);
          if (!/apply/i.test(text) && !/interested/i.test(text) && !(href && /apply|job_app/i.test(href))) continue;
          const label = text.toLowerCase();
          if (/how to apply|jump to|apply filters|filter|interested in (this|other) (job|role)/.test(label)) continue;
          const anchor = !href || href === "#" || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href);
          const score =
            (anchor ? 1 : 3) +
            (/^apply/.test(label) ? 2 : 0) +
            (/apply here|apply now|apply for this job|start application|i'?m interested/.test(label) ? 1 : 0);
          if (score > bestScore) {
            best = candidate;
            bestScore = score;
          }
        }
        if (best) return best;
      }
      return null;
    };

    /** What the Apply control points to, and whether following it moves to another page. */
    const applyDestination = async (apply: Locator): Promise<{ board?: string; navigational: boolean }> => {
      const href = await apply.getAttribute("href").catch(() => null);
      if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) return { navigational: false };
      try {
        const here = new URL(work.url());
        const destination = new URL(href, here);
        const kind = classifyApplyLink({ url: destination.toString() });
        if (kind.key === "board") return { board: kind.site ?? "a job board", navigational: true };
        const looksLikeApplication =
          /(apply|career|vacanc|recruit|application|form)/i.test(destination.pathname) || /(apply|career|vacanc|recruit|application|form)/i.test(href);
        return { navigational: destination.hostname !== here.hostname || looksLikeApplication };
      } catch {
        return { navigational: false };
      }
    };

    /** Clicks Next or Continue on a multi-step form, never a submit button. */
    const goNextStep = async (): Promise<boolean> => {
      const labels = [/^next( step)?$/i, /^continue$/i, /^save (and|&) continue$/i, /^proceed$/i, /^next:/i];
      for (const frame of work.frames()) {
        for (const label of labels) {
          const button = frame.getByRole("button", { name: label }).filter({ visible: true }).first();
          if ((await button.count()) === 0) continue;
          const type = await button.getAttribute("type").catch(() => null);
          if (type === "submit") continue;
          const clicked = await button.click({ timeout: 3000 }).then(() => true).catch(() => false);
          if (!clicked) continue;
          await work.waitForLoadState("domcontentloaded").catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 1200));
          note("Moved to the next step", { url: work.url() });
          return true;
        }
      }
      return false;
    };

    /** Visible required fields that are still empty after filling. */
    const missingRequired = async (): Promise<string[]> => {
      try {
        return await work.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLInputElement>("input[required], textarea[required], select[required]"))
            .filter((el) => {
              const style = window.getComputedStyle(el);
              if (style.visibility === "hidden" || style.display === "none") return false;
              if (el.type === "checkbox" || el.type === "radio") return !el.checked;
              return !el.value;
            })
            .map((el) => (el.getAttribute("name") || el.id || el.getAttribute("placeholder") || "a required field").slice(0, 60)),
        );
      } catch {
        return [];
      }
    };

    let followedApply = 0;
    let outcome: { filled: { field: string; value: string }[]; skipped: { field: string; reason: string }[] } = {
      filled: [],
      skipped: [],
    };
    const visited = new Set<string>();

    // A listing page often has an unrelated newsletter form. Follow an Apply
    // control to the real application page before filling anything, up to 3 hops.
    for (let hop = 0; hop < 3; hop++) {
      if (blockIfBoard()) return result;
      const current = work.url();
      note("Opened the page", { url: current });
      const repeat = visited.has(current) && hop > 0;
      visited.add(current);

      const obstacle = await checkPage();
      if (obstacle) {
        note("Stopped", { why: obstacle });
        result.status = "blocked";
        result.reason = obstacle;
        return result;
      }

      const emailPath = await readEmailPath();
      if (emailPath) {
        note("Found an email application", { why: emailPath });
        result.status = "email";
        result.email = emailPath;
        result.reason = "This listing asks for an email application.";
        result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
        return result;
      }

      if (await looksLikeAccountPage()) {
        note("Stopped", { why: "Account or dashboard page" });
        result.status = "blocked";
        result.reason = "That page is an account or dashboard page, not an application form.";
        result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
        return result;
      }

      const strong = await hasStrongField();
      if (!strong) await dismissOverlays();
      const apply = await findApplyControl();
      const destination = apply ? await applyDestination(apply) : { navigational: false };
      if (apply) note("Found an Apply control", { why: (await apply.innerText().catch(() => "")).trim().slice(0, 80) || "link" });
      if (destination.board) {
        note("Stopped", { why: `Apply leads to ${destination.board}` });
        result.status = "blocked";
        result.reason = `The Apply button leads to ${destination.board}. Apply there yourself, then mark it applied.`;
        result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
        return result;
      }

      if (strong && (!destination.navigational || followedApply > 0)) {
        outcome = await fillFields();
        note("Filled the form", { result: `${outcome.filled.length} filled, ${outcome.skipped.length} need you` });
        if (outcome.filled.length > 0) {
          // Multi-step forms: fill the next screens too, but never submit them.
          for (let step = 0; step < 3; step++) {
            if (!(await goNextStep())) break;
            const more = await fillFields();
            outcome.filled.push(...more.filled);
            outcome.skipped.push(...more.skipped);
          }
          for (const field of await missingRequired()) {
            if (!outcome.skipped.some((item) => item.field === field)) {
              outcome.skipped.push({ field, reason: "Required and still empty" });
            }
          }
          break;
        }
      }

      if (!apply) {
        note("No Apply control on the page");
        break;
      }
      if (repeat) {
        note("Apply led back to the same page");
        break;
      }

      followedApply++;
      const before = work.url();
      note("Clicked Apply", { url: before });
      const href = await apply.getAttribute("href").catch(() => null);
      const popupPromise = work.context().waitForEvent("page", { timeout: 4000 }).catch(() => null);
      await apply.click({ timeout: 6000 }).catch(() => {});
      // A backdrop can swallow the first click. Clear banners and try once more.
      if (work.url() === before) {
        if (await dismissOverlays()) await apply.click({ timeout: 6000 }).catch(() => {});
      }
      const popup = await popupPromise;
      work = popup ?? work;
      await work.waitForLoadState("domcontentloaded").catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (!popup && work.url() === before && href && !href.startsWith("#")) {
        const direct = new URL(href, before).toString();
        await work.goto(direct, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      }
    }

    result.filled = outcome.filled;
    result.skipped = outcome.skipped;
    result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);

    if (outcome.filled.length === 0) {
      result.status = "blocked";
      result.reason = followedApply > 0 ? "I followed Apply but found no form I can fill." : "I could not find a form I can fill on that page.";
      return result;
    }

    if (input.allowSubmit) {
      const submit = work
        .locator('button[type="submit"], input[type="submit"], button:has-text("Submit application"), button:has-text("Send application")')
        .first();
      if ((await submit.count()) === 0) {
        result.status = "blocked";
        result.reason = "I filled the form but could not find its submit button. Open the page and submit it yourself.";
        return result;
      }
      await submit.click();
      await work.waitForLoadState("domcontentloaded").catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const body = await work.locator("body").innerText().catch(() => "");
      const confirmed =
        /thank you|application (has been|was) (submitted|received|sent)|successfully (submitted|applied)|we('| ha)ve received your application|your application has been received/i.test(
          body,
        );
      result.submitted = true;
      result.pageText = body.slice(0, 500);
      result.reason = confirmed
        ? "Application submitted and confirmed by the page."
        : "Clicked submit but I did not see a confirmation message. Check the page before treating it as sent.";
    }
    return result;
  } catch (error) {
    result.status = "blocked";
    result.reason = error instanceof Error ? `I stopped: ${error.message.slice(0, 160)}` : "I stopped unexpectedly.";
    return result;
  } finally {
    // Every outcome keeps an image of where the agent actually stopped, so the
    // user never has to guess what it saw.
    try {
      result.url = work.url();
      if (!result.screenshot) result.screenshot = await work.screenshot({ fullPage: true });
    } catch {
      // A closed page has nothing to capture.
    }
    note("Finished", { url: result.url, result: result.status, why: result.reason });
    result.trace = trace;
    await browser.close();
  }
}
