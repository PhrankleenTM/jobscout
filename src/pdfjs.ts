// Loads the PDF reader only when a file is chosen.
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}
