import { useState } from "react";
import { readCv } from "./readCv";

export interface Cv {
  baseCv: string;
  cvName: string;
  cvPages: number;
}

export default function CvUpload({
  cv,
  onChange,
  onFile,
  onRemove,
}: {
  cv: Cv;
  onChange: (cv: Cv) => void;
  onFile?: (file: File, pages: number) => Promise<void>;
  onRemove?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const take = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("That PDF is over 5 MB. Please use a smaller file.");
      const { text, pages } = await readCv(file);
      onChange({ baseCv: text, cvName: file.name, cvPages: pages });
      if (onFile) {
        try {
          await onFile(file, pages);
        } catch (e) {
          throw new Error(e instanceof Error ? `The PDF was read but could not be saved. ${e.message}` : "The PDF was read but could not be saved.");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "This PDF could not be read.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (onRemove) await onRemove();
      onChange({ baseCv: "", cvName: "", cvPages: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The CV could not be removed.");
    } finally {
      setBusy(false);
    }
  };

  const picker = (
    <input id="cv" type="file" accept="application/pdf,.pdf" className="sr" disabled={busy} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
  );

  return (
    <div className="field" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]); }}>
      {cv.cvName ? (
        <>
          <div className="file">
            <span className="avatar" aria-hidden="true">PDF</span>
            <div>
              <b>{cv.cvName}</b>
              <p className="hint">Read {cv.cvPages} {cv.cvPages === 1 ? "page" : "pages"}</p>
            </div>
          </div>
          <details>
            <summary>Check what the scout read</summary>
            <pre>{cv.baseCv}</pre>
          </details>
          <div className="two actions">
            <label className="button">{busy ? "Working..." : "Replace"}{picker}</label>
            <button type="button" disabled={busy} onClick={remove}>Remove</button>
          </div>
        </>
      ) : (
        <label className="drop">
          <b>{busy ? "Reading and saving your CV..." : "Upload your CV"}</b>
          <span className="hint">PDF, up to 5 MB. Tap to choose or drop it here.</span>
          {picker}
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
