// First-run setup. One step at a time, then the app opens.
import { useState } from "react";
import type { OnboardingState } from "./api";
import CvUpload, { type Cv } from "./CvUpload";
import Loader from "./Loader";
import type { Preferences } from "./types";

const TIMEZONES = ["Africa/Lagos", "Africa/Accra", "Africa/Nairobi", "Africa/Johannesburg", "Europe/London", "America/New_York"];
const LEVELS = ["Internship", "Graduate trainee", "Entry level", "Mid level", "Senior"] as const;
const STEPS = ["You", "CV", "Job search", "Plan"];

export default function Onboarding({
  profile,
  prefs,
  onChangeCv,
  onProfile,
  onPrefs,
  onUploadCv,
  onRemoveCv,
  onFinish,
}: {
  profile: OnboardingState;
  prefs: Preferences;
  onChangeCv: (cv: Cv) => void;
  onProfile: (patch: { fullName?: string; phone?: string; timezone?: string; acceptTerms?: boolean; state?: string }) => Promise<void>;
  onPrefs: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  onUploadCv: (file: File, pages: number) => Promise<void>;
  onRemoveCv: () => Promise<void>;
  onFinish: () => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile.full_name || prefs.fullName);
  const [phone, setPhone] = useState(profile.phone || prefs.phone);
  const [timezone, setTimezone] = useState(profile.timezone || "Africa/Lagos");
  const [terms, setTerms] = useState(Boolean(profile.terms_accepted_at));
  const [roles, setRoles] = useState(prefs.roles.join(", "));
  const [locations, setLocations] = useState(prefs.locations.join(", "));
  const [levels, setLevels] = useState<Preferences["levels"]>(prefs.levels);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const split = (value: string) => value.split(",").map((part) => part.trim()).filter(Boolean);

  const next = async () => {
    setError("");
    if (step === 0) {
      if (!name.trim()) return setError("Add your full name.");
      if (!terms) return setError("Accept the terms to continue.");
      setBusy(true);
      try {
        await onProfile({ fullName: name.trim(), phone: phone.trim(), timezone, acceptTerms: true, state: "cv" });
        onPrefs("fullName", name.trim());
        onPrefs("phone", phone.trim());
        setStep(1);
      } catch (e) {
        setError(e instanceof Error ? e.message : "That could not be saved.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (step === 1) {
      if (!prefs.baseCv && !profile.has_cv) return setError("Upload your CV first.");
      setStep(2);
      return;
    }
    if (step === 2) {
      if (split(roles).length === 0) return setError("Add at least one role.");
      onPrefs("roles", split(roles));
      onPrefs("locations", split(locations));
      onPrefs("levels", levels);
      setStep(3);
      return;
    }
    setBusy(true);
    try {
      await onFinish();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Setup could not be finished.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app onboard">
      <main>
        <header className="hero">
          <div className="row">
            <div className="brand">Job Scout</div>
          </div>
          <h1>Let us set you up</h1>
          <p className="hint">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>
        </header>

        <section className="card">
          {step === 0 && (
            <>
              <label className="field" htmlFor="ob-name">
                <span className="label">Full name</span>
                <input id="ob-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </label>
              <label className="field" htmlFor="ob-phone">
                <span className="label">Phone number</span>
                <input id="ob-phone" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
              </label>
              <label className="field" htmlFor="ob-tz">
                <span className="label">Timezone</span>
                <select id="ob-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                  {[...new Set([timezone, ...TIMEZONES])].map((zone) => (
                    <option key={zone} value={zone}>{zone}</option>
                  ))}
                </select>
              </label>
              <label className="field check">
                <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
                <span>I accept the terms of service and privacy policy.</span>
              </label>
            </>
          )}

          {step === 1 && (
            <>
              <h2>Your CV</h2>
              <p className="hint">PDF, up to 5 MB. It is only used to write your applications.</p>
              <CvUpload cv={prefs} onChange={onChangeCv} onFile={onUploadCv} onRemove={onRemoveCv} />
            </>
          )}

          {step === 2 && (
            <>
              <label className="field" htmlFor="ob-roles">
                <span className="label">Roles you want</span>
                <span className="hint">Separate with commas.</span>
                <input id="ob-roles" value={roles} onChange={(e) => setRoles(e.target.value)} placeholder="Frontend developer, Admin officer" />
              </label>
              <label className="field" htmlFor="ob-locations">
                <span className="label">Locations</span>
                <span className="hint">Separate with commas.</span>
                <input id="ob-locations" value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="Lagos, Anambra" />
              </label>
              <div className="field">
                <div className="label">Levels</div>
                <div className="chips">
                  {LEVELS.map((level) => {
                    const on = levels.includes(level);
                    return (
                      <button
                        type="button"
                        key={level}
                        className="chip"
                        aria-pressed={on}
                        onClick={() => setLevels(on ? levels.filter((l) => l !== level) : [...levels, level])}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2>You are ready</h2>
              <p className="hint">
                You are on the <b>{profile.plan_name ?? "Free"}</b> plan. You can upgrade later in Settings.
              </p>
              <ul className="hint">
                <li>Scans run daily and you can start one now.</li>
                <li>Every application waits for your approval.</li>
                <li>Nothing is sent without you saying yes.</li>
              </ul>
            </>
          )}

          {error && <p className="error" role="alert">{error}</p>}

          <div className="two actions">
            {step > 0 ? (
              <button type="button" onClick={() => { setError(""); setStep(step - 1); }} disabled={busy}>Back</button>
            ) : (
              <span />
            )}
            <button type="button" className="primary" onClick={() => void next()} disabled={busy}>
              {busy ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Saving...</span> : step === 3 ? "Open Job Scout" : "Continue"}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
