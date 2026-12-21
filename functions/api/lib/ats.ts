// Rough ATS keyword match between a job advert and an application draft.
// It is a hint for the applicant, not a gate: the hard rules and the truth
// check still decide what can be sent.

const STOP = new Set(
  (
    "a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves shall may might must also using use used get got make made job role work working company applicant apply application years year per plus etc via within across among able looking seeking required requirements responsibilities qualifications candidate candidates ideal preferred strong good excellent experience skills skill knowledge understanding team teams environment ability opportunities opportunity benefits salary naira monthly location remote hybrid onsite full part time contract internship"
  ).split(/\s+/),
);

function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

function terms(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9+#.]{2,}/g) ?? []).map((term) => singular(term.replace(/\.+$/, "")));
}

/** Every string inside a draft, so JSON keys are not counted as content. */
export function flattenText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(flattenText).join(" ");
  if (value && typeof value === "object") return Object.values(value).map(flattenText).join(" ");
  return "";
}

export interface AtsResult {
  score: number;
  matched: string[];
  missing: string[];
}

export function atsScore(jobText: string, draftText: string, limit = 20): AtsResult {
  const weight = new Map<string, number>();
  for (const term of terms(jobText)) {
    if (STOP.has(term)) continue;
    weight.set(term, (weight.get(term) ?? 0) + 1);
  }
  const keywords = [...weight.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
  if (!keywords.length) return { score: 100, matched: [], missing: [] };

  const have = new Set(terms(draftText));
  const matched: string[] = [];
  const missing: string[] = [];
  let hit = 0;
  let total = 0;
  for (const [term, count] of keywords) {
    total += count;
    if (have.has(term)) {
      hit += count;
      matched.push(term);
    } else {
      missing.push(term);
    }
  }
  return { score: Math.round((hit / total) * 100), matched, missing };
}
