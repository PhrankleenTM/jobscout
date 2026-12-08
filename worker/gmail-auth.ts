// One-time Google sign-in for read-only Gmail access. Saves the refresh token to .env.local.
import fs from "node:fs";
import http from "node:http";
import { google } from "googleapis";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Start from the current environment if there is no file.
}

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local first. See the setup steps.");
  process.exit(1);
}

const port = 53682;
const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
const oauth = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
const url = oauth.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"],
});

console.log("\nOpen this link in your browser and sign in with the Google account that gets Jobberman alerts:\n");
console.log(url + "\n");

const code = await new Promise<string>((resolve, reject) => {
  const server = http.createServer((req, res) => {
    const here = new URL(req.url ?? "/", redirectUri);
    if (here.pathname !== "/oauth2callback") {
      res.writeHead(404).end();
      return;
    }
    const error = here.searchParams.get("error");
    const got = here.searchParams.get("code");
    res.writeHead(200, { "content-type": "text/plain" });
    res.end(error ? "Sign-in was cancelled. You can close this tab." : "Done. You can close this tab and return to the terminal.");
    server.close();
    if (error) reject(new Error(error));
    else if (got) resolve(got);
    else reject(new Error("No code returned."));
  });
  server.listen(port, "127.0.0.1");
});

const { tokens } = await oauth.getToken(code);
if (!tokens.refresh_token) {
  console.error("Google did not return a refresh token. Run this again and approve access.");
  process.exit(1);
}

const lines = fs.readFileSync(".env.local", "utf8").split(/\r?\n/);
const kept = lines.filter((line) => line && !line.startsWith("GOOGLE_REFRESH_TOKEN="));
kept.push(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
fs.writeFileSync(".env.local", kept.join("\n") + "\n");
console.log("Gmail read access saved to .env.local. Nothing was printed here.");
