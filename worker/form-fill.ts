// Fills simple application forms. It never bypasses a login or CAPTCHA,
// and it never submits unless the caller explicitly allows it.
import { chromium, type Locator } from "playwright-core";
import { existsSync } from "node:fs";
import type { Preferences } from "../src/types";

export interface FormDraft {
  coverLetter: string;
}

export interface FillResult {
  status: "filled" | "blocked";
  reason?: string;
  url: string;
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
  const info = await field.evaluate((el) => {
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
  return info;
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

    const checkPage = async () => {
      const html = await work.content();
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

    let obstacle = await checkPage();
    if (obstacle) {
      result.status = "blocked";
      result.reason = obstacle;
      return result;
    }

    const usableFields = async () => {
      const all = work.locator("input, textarea, select");
      let n = 0;
      for (let i = 0; i < (await all.count()); i++) {
        const f = all.nth(i);
        const type = (await f.getAttribute("type"))?.toLowerCase();
        if (await f.isVisible().catch(() => false) && !["hidden", "submit", "button", "checkbox", "radio", "search"].includes(type ?? "")) n++;
      }
      return n;
    };

    // Listings often have an Apply button before the actual form.
    if ((await usableFields()) === 0) {
      const apply = work.getByRole("link", { name: /^apply( now| for this job| online)?$/i }).or(
        work.getByRole("button", { name: /^apply( now| for this job| online)?$/i }),
      ).first();
      if ((await apply.count()) > 0) {
        const popupPromise = work.context().waitForEvent("page", { timeout: 2500 }).catch(() => null);
        await apply.click().catch(() => {});
        const popup = await popupPromise;
        work = popup ?? work;
        await work.waitForLoadState("domcontentloaded").catch(() => {});
        obstacle = await checkPage();
        if (obstacle) {
          result.status = "blocked";
          result.reason = obstacle;
          return result;
        }
      }
    }

    const fields = work.locator("input, textarea, select");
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
          result.skipped.push({ field: label, reason: "No CV file available" });
          continue;
        }
        await field.setInputFiles(input.cvPath);
        result.filled.push({ field: label, value: "CV attached" });
        continue;
      }
      if (!wanted.value) {
        result.skipped.push({ field: label, reason: wanted.reason ?? "No safe answer known" });
        continue;
      }
      try {
        if (desc.tag === "select") {
          const options = await field.locator("option").allTextContents();
          const match = options.find((o) => o.trim().toLowerCase() === wanted.value!.toLowerCase());
          if (!match) {
            result.skipped.push({ field: label, reason: "No matching option" });
            continue;
          }
          await field.selectOption({ label: match.trim() });
        } else {
          await field.fill(wanted.value);
        }
        result.filled.push({ field: label, value: wanted.value.slice(0, 60) });
      } catch (error) {
        result.skipped.push({ field: label, reason: error instanceof Error ? error.message.slice(0, 80) : "Could not fill" });
      }
    }

    result.screenshot = await work.screenshot({ fullPage: true }).catch(() => undefined);

    if (input.allowSubmit) {
      const submit = work.locator('button[type="submit"], input[type="submit"]').first();
      if ((await submit.count()) > 0) {
        await submit.click();
        await work.waitForLoadState("domcontentloaded");
        result.submitted = true;
      }
    }
    result.pageText = (await work.locator("body").innerText().catch(() => "")).slice(0, 500);
    return result;
  } finally {
    await browser.close();
  }
}
