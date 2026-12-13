// One place decides what kind of application link a job has, so the UI, the API
// and the worker all agree. Pure functions only, safe in the browser and Node.

export type ApplyKindKey = "board" | "ats" | "form" | "listing";

export interface ApplyKind {
  key: ApplyKindKey;
  /** Human name of the board or ATS, when one is recognised. */
  site?: string;
  label: string;
}

export interface ApplyLinkInput {
  url?: string | null;
  source?: string | null;
  applyMethod?: string | null;
}

/** Sites whose terms do not allow automated applications. */
const BOARDS: { name: string; pattern: RegExp }[] = [
  { name: "Indeed", pattern: /(^|\.)indeed\./i },
  { name: "Jobberman", pattern: /(^|\.)jobberman\./i },
  { name: "LinkedIn", pattern: /(^|\.)linkedin\.com$/i },
  { name: "Glassdoor", pattern: /(^|\.)glassdoor\./i },
  { name: "Telegram", pattern: /(^|\.)t\.me$|(^|\.)telegram\./i },
];

/** Applicant tracking systems and form builders with a plain application form. */
const ATS: { name: string; pattern: RegExp }[] = [
  { name: "Greenhouse", pattern: /greenhouse\.io/i },
  { name: "Lever", pattern: /lever\.co/i },
  { name: "Workable", pattern: /workable\.com/i },
  { name: "BambooHR", pattern: /bamboohr\.com/i },
  { name: "SmartRecruiters", pattern: /smartrecruiters\.com/i },
  { name: "Ashby", pattern: /ashbyhq\.com/i },
  { name: "Workday", pattern: /(myworkdayjobs|workday)\.com/i },
  { name: "iCIMS", pattern: /icims\.com/i },
  { name: "Jobvite", pattern: /jobvite\.com/i },
  { name: "Recruitee", pattern: /recruitee\.com/i },
  { name: "Teamtailor", pattern: /teamtailor\.com/i },
  { name: "Breezy", pattern: /breezy\.hr/i },
  { name: "JazzHR", pattern: /jazzhr\.com/i },
  { name: "Zoho Recruit", pattern: /zoho(recruit)?\./i },
  { name: "Google Forms", pattern: /docs\.google\.com\/forms|forms\.gle/i },
  { name: "Microsoft Forms", pattern: /forms\.(office|microsoft)\.com/i },
  { name: "Typeform", pattern: /typeform\.com/i },
  { name: "Jotform", pattern: /jotform\.com/i },
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function boardFor(url: string, source: string): string | null {
  const host = hostOf(url);
  const fromUrl = BOARDS.find((b) => b.pattern.test(host));
  if (fromUrl) return fromUrl.name;
  // A feed can label a job "Indeed" even when the stored link is a redirect.
  const named = BOARDS.find((b) => b.name !== "Telegram" && new RegExp(`\\b${b.name}\\b`, "i").test(source));
  return named?.name ?? null;
}

function atsFor(url: string): string | null {
  return ATS.find((a) => a.pattern.test(url))?.name ?? null;
}

/**
 * Reads a job's application link and says what the agent can do with it.
 * `url` should be apply_url when present, otherwise source_url.
 */
export function classifyApplyLink(input: ApplyLinkInput): ApplyKind {
  const url = input.url?.trim() ?? "";
  const board = url ? boardFor(url, input.source ?? "") : null;
  if (board) {
    return {
      key: "board",
      site: board,
      label: `You must apply yourself on ${board}. The agent will not automate it.`,
    };
  }

  const ats = url ? atsFor(url) : null;
  if (ats) return { key: "ats", site: ats, label: `Direct application form on ${ats}. The agent can fill it.` };

  if (input.applyMethod === "form") return { key: "form", label: "Direct application form. The agent can fill it." };
  if (!url) return { key: "listing", label: "No application link saved. Open the source listing." };
  return { key: "listing", label: "Listing page. The agent will open it and follow its Apply button." };
}

/** True when the link must never be queued for the form worker. */
export function isBlockedBoard(input: ApplyLinkInput): boolean {
  return classifyApplyLink(input).key === "board";
}
