// Reads the job page and saves it to Job Scout with a personal API token.
const API_DEFAULT = "https://br-odd-union-bdmjnufx-api.compute.c-8.us-east-2.aws.neon.tech";
const el = (id) => document.getElementById(id);
const status = (text) => { el("status").textContent = text; };

async function loadSettings() {
  const saved = await chrome.storage.local.get({ apiUrl: API_DEFAULT, token: "" });
  el("apiUrl").value = saved.apiUrl;
  el("token").value = saved.token;
}

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const pick = (selectors) => {
        for (const selector of selectors) {
          const node = document.querySelector(selector);
          const text = node && node.innerText ? node.innerText.trim() : "";
          if (text) return text;
        }
        return "";
      };
      const title = pick(["h1", "[class*='job-title']", "[class*='jobTitle']", "[class*='title']"]) || document.title;
      const company = pick(["[class*='company-name']", "[class*='companyName']", "[itemprop='hiringOrganization']", "[class*='company']"]);
      const place = pick(["[class*='location']", "[itemprop='jobLocation']"]);
      const description = pick(["main", "[class*='job-description']", "[class*='description']", "article"]) || document.body.innerText || "";
      return { url: window.location.href, title, company, location: place, description: description.slice(0, 20000) };
    },
  });
  return injected?.result ?? null;
}

async function init() {
  await loadSettings();
  try {
    const page = await readPage();
    if (!page) return;
    el("url").value = page.url;
    el("title").value = page.title;
    el("company").value = page.company;
    el("location").value = page.location;
    el("description").value = page.description;
  } catch {
    status("Could not read this page. Open a job page and try again.");
  }
}

el("save").addEventListener("click", async () => {
  const apiUrl = el("apiUrl").value.trim().replace(/\/+$/, "");
  const token = el("token").value.trim();
  await chrome.storage.local.set({ apiUrl, token });
  if (!token) {
    status("Paste a token under Extension settings first.");
    return;
  }
  el("save").disabled = true;
  status("Saving...");
  try {
    const res = await fetch(`${apiUrl}/api/jobs/clip`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        url: el("url").value,
        title: el("title").value,
        company: el("company").value,
        location: el("location").value,
        description: el("description").value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      status(data.error || `Failed (${res.status}).`);
      return;
    }
    status("Saved. It is waiting in Job Scout.");
  } catch {
    status("Could not reach Job Scout. Check the API address.");
  } finally {
    el("save").disabled = false;
  }
});

void init();
