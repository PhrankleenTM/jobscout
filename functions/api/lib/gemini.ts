// Small Gemini client shared by the application preparation routes.
const API = "https://generativelanguage.googleapis.com/v1beta/models";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

function model(): string {
  return process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

export async function askGemini(prompt: string, system: string, maxTokens = 4000): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set.");
  let lastError = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${API}/${model()}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (res.status === 429 || res.status >= 500) {
      lastError = `Gemini returned ${res.status}`;
      const retry = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(retry) && retry > 0 ? retry * 1000 : 8000 * (attempt + 1));
      continue;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(`Gemini returned ${res.status}${body?.error?.message ? `: ${body.error.message.slice(0, 200)}` : ""}`);
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    if (text) return text;
    lastError = "Gemini returned an empty answer";
    await sleep(4000);
  }
  throw new Error(lastError || "Gemini did not answer.");
}

export function parseJson<T>(text: string): T {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  // Models sometimes leave a trailing comma before a closing bracket.
  const repaired = cleaned.replace(/,\s*([}\]])/g, "$1");
  try {
    return JSON.parse(repaired) as T;
  } catch {
    throw new Error("The AI answer was incomplete and could not be read.");
  }
}
