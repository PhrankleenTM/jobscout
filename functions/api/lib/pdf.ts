// A4 CV renderer: Helvetica, 1.2 cm top margin, centred headings with rules, selectable text.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Preferences } from "../../../src/types";
import type { ApplicationDraft } from "./tailor";

const A4: [number, number] = [595.28, 841.89];
const TOP = 34; // 1.2 cm in points
const SIDE = 56; // about 2 cm
const BOTTOM = 56;
const INK = rgb(0.07, 0.07, 0.07);
const RULE = rgb(0.27, 0.27, 0.27);

const clean = (text: string) => text.replace(/\u2014/g, ", ").replace(/\s+,/g, ",").trim();

export function cvFileName(role: string): string {
  const safe = role.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "Role";
  return `Franklyn Eziofor CV ${safe}.pdf`;
}

export async function renderCv(draft: ApplicationDraft, prefs: Preferences): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(cvFileName(draft.cv.headline));
  doc.setAuthor(prefs.fullName);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const maxWidth = A4[0] - SIDE * 2;

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - TOP;

  const nextPage = () => {
    page = doc.addPage(A4);
    y = A4[1] - TOP;
  };
  const room = (needed: number) => {
    if (y - needed < BOTTOM) nextPage();
  };
  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    for (const paragraph of clean(text).split(/\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const attempt = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(attempt, size) <= width) line = attempt;
        else {
          if (line) lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    return lines.length ? lines : [""];
  };
  const write = (text: string, font: PDFFont, size: number, opts: { align?: "left" | "center"; indent?: number; color?: typeof INK; gap?: number } = {}) => {
    const indent = opts.indent ?? 0;
    const lines = wrap(text, font, size, maxWidth - indent);
    for (const line of lines) {
      room(size * 1.5);
      const width = font.widthOfTextAtSize(line, size);
      const x = opts.align === "center" ? SIDE + (maxWidth - width) / 2 : SIDE + indent;
      page.drawText(line, { x, y: y - size, size, font, color: opts.color ?? INK });
      y -= size * 1.5;
    }
    y -= opts.gap ?? 0;
  };
  const heading = (text: string) => {
    room(36);
    y -= 14;
    const size = 10;
    const label = clean(text).toUpperCase();
    const width = bold.widthOfTextAtSize(label, size);
    page.drawText(label, { x: SIDE + (maxWidth - width) / 2, y: y - size, size, font: bold, color: INK });
    y -= size + 4;
    page.drawLine({ start: { x: SIDE, y }, end: { x: SIDE + maxWidth, y }, thickness: 0.7, color: RULE });
    y -= 8;
  };
  const bullet = (text: string) => {
    room(16);
    page.drawText("•", { x: SIDE, y: y - 10, size: 10, font: regular, color: INK });
    write(text, regular, 10, { indent: 12 });
  };

  const name = prefs.fullName.toUpperCase();
  const nameSize = 17;
  page.drawText(name, { x: SIDE + (maxWidth - bold.widthOfTextAtSize(name, nameSize)) / 2, y: y - nameSize, size: nameSize, font: bold, color: INK });
  y -= nameSize + 6;

  const contact = [prefs.email, prefs.phone, prefs.linkedin, prefs.github, prefs.portfolio].filter(Boolean).join("  |  ");
  write(contact, regular, 8.5, { align: "center", gap: 2 });
  write(draft.cv.headline, italic, 10, { align: "center", gap: 4 });

  if (draft.cv.summary) {
    heading("Profile");
    write(draft.cv.summary, regular, 10);
  }

  if (draft.cv.skills.length) {
    heading("Skills");
    write(draft.cv.skills.map(clean).join("  •  "), regular, 10);
  }

  if (draft.cv.projects.length) {
    heading("Key Projects");
    for (const project of draft.cv.projects) {
      room(16);
      page.drawText("•", { x: SIDE, y: y - 10, size: 10, font: regular, color: INK });
      write(`${clean(project.name)}: ${clean(project.detail)}`, regular, 10, { indent: 12 });
    }
  }

  if (draft.cv.experience.length) {
    heading("Experience");
    for (const item of draft.cv.experience) {
      room(34);
      write(item.title, bold, 10.5, { gap: 0 });
      write([item.employer, item.dates].filter(Boolean).join("  |  "), italic, 9.5, { gap: 2 });
      for (const point of item.bullets) bullet(point);
      y -= 4;
    }
  }

  if (draft.cv.education.length) {
    heading("Education");
    for (const item of draft.cv.education) {
      room(24);
      write(item.qualification, bold, 10.5, { gap: 0 });
      write([item.school, item.dates].filter(Boolean).join("  |  "), regular, 9.5, { gap: 4 });
    }
  }

  if (draft.cv.certifications.length) {
    heading("Certifications");
    write(draft.cv.certifications.map(clean).join("  •  "), regular, 10);
  }

  if (draft.cv.languages.length) {
    heading("Languages");
    write(draft.cv.languages.map(clean).join("  •  "), regular, 10);
  }

  return Buffer.from(await doc.save());
}
