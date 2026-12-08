import { loadPdfjs } from "./pdfjs";

export const MAX_BYTES = 5 * 1024 * 1024;

/** Reads the text of a PDF in the browser. Throws an Error with a message fit to show the user. */
export async function readCv(file: File): Promise<{ text: string; pages: number }> {
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") throw new Error("That is not a PDF. Choose your CV as a PDF file.");
  if (file.size > MAX_BYTES) throw new Error("That file is over 5 MB. Export a smaller PDF.");

  const pdfjs = await loadPdfjs().catch(() => {
    throw new Error("The PDF reader did not load. Check your connection and try again.");
  });
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join(""));
    }
    const text = pages.join("\n\n").trim();
    if (text.replace(/\s/g, "").length < 100)
      throw new Error("No readable text found. This looks like a scan or photo. Export your CV from Word or Google Docs as a PDF.");
    return { text, pages: doc.numPages };
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") throw new Error("This PDF has a password. Upload a copy without one.");
    if (e instanceof Error && e.message.startsWith("No readable")) throw e;
    throw new Error("This PDF could not be read. Try exporting it again.");
  } finally {
    await task.destroy();
  }
}
