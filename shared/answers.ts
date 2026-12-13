// Shared helpers for turning a form question into a stable key and matching
// a saved answer back to it. The API and the worker must use the same rules.

export interface SavedAnswer {
  answerKey: string;
  question: string;
  answer: string;
}

/** A stable, low-noise key for a question, so the same wording matches again. */
export function answerKey(question: string): string {
  return question
    .toLowerCase()
    .replace(/[*?:]+/g, " ")
    .replace(/\b(required|optional|please|kindly)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

/**
 * Finds the best saved answer for a question. Exact keys win. A longer key
 * that sits inside the question also matches, so "notice period" answers
 * "what is your current notice period" on another form.
 */
export function findSavedAnswer(saved: SavedAnswer[], question: string): string | null {
  const key = answerKey(question);
  if (!key) return null;
  const exact = saved.find((item) => item.answerKey === key);
  if (exact) return exact.answer;

  const words = key.split(" ");
  const nearby = saved
    .filter((item) => item.answerKey.length >= 8)
    .filter((item) => {
      const parts = item.answerKey.split(" ");
      let at = 0;
      for (const part of parts) {
        const found = words.indexOf(part, at);
        if (found === -1) return false;
        at = found + 1;
      }
      return true;
    })
    .sort((a, b) => b.answerKey.length - a.answerKey.length);
  return nearby[0]?.answer ?? null;
}

/** True when a saved answer selects this option, including comma separated answers. */
export function answerMatchesOption(answer: string, option: string): boolean {
  const target = optionKey(option);
  if (!target) return false;
  return answer
    .split(/[,;]+|\band\b/i)
    .map((part) => optionKey(part))
    .filter(Boolean)
    .some((part) => part === target || (part.length >= 3 && (target.includes(part) || part.includes(target))));
}

function optionKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
