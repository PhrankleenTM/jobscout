import type { VercelRequest, VercelResponse } from "@vercel/node";
import https from "node:https";

export const config = { api: { bodyParser: false } };

const UPSTREAM_HOST = "ep-aged-mode-bdff80qn.neonauth.c-8.us-east-2.aws.neon.tech";
const UPSTREAM_PREFIX = "/job_scout/auth";

export default function handler(req: VercelRequest, res: VercelResponse) {
  const raw = req.url ?? "/";
  const queryIndex = raw.indexOf("?");
  const rawQuery = queryIndex >= 0 ? raw.slice(queryIndex + 1) : "";

  const passed = new URLSearchParams(rawQuery).get("path") ?? "";
  let path = decodeURIComponent(passed);
  if (!path) {
    const pathname = (queryIndex >= 0 ? raw.slice(0, queryIndex) : raw).replace(/\/+$/, "");
    path = pathname.replace(/^\/(neon-auth|api\/auth)\/?/, "");
  }
  path = path.replace(/^\/+/, "");

  const headers: Record<string, string | string[] | undefined> = { ...req.headers };
  delete headers.host;
  delete headers["content-length"];
  headers.host = UPSTREAM_HOST;
  headers["x-forwarded-host"] = UPSTREAM_HOST;
  headers["x-forwarded-proto"] = "https";

  const upstream = https.request(
    {
      hostname: UPSTREAM_HOST,
      path: `${UPSTREAM_PREFIX}/${path}`,
      method: req.method,
      headers,
    },
    (response) => {
      res.status(response.statusCode ?? 502);
      for (const [name, value] of Object.entries(response.headers)) {
        if (value === undefined) continue;
        const lower = name.toLowerCase();
        if (lower === "transfer-encoding") continue;
        if (lower === "set-cookie") {
          const list = (Array.isArray(value) ? value : [value]).map((cookie) =>
            cookie.replace(/;\s*domain=[^;]*/gi, ""),
          );
          res.setHeader("set-cookie", list);
          continue;
        }
        res.setHeader(name, value);
      }
      response.pipe(res);
    },
  );

  upstream.on("error", (error) => {
    console.error("auth proxy failed", error);
    if (!res.headersSent) res.status(502).json({ error: "Auth proxy failed" });
    else res.end();
  });

  req.pipe(upstream);
}
