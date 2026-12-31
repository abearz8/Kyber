/**
 * Convert a file buffer into LLM-ready content.
 * Port of sources/syllabus_parser/extract.py
 *
 * For text PDFs / .txt files: extract the text locally.
 * For scanned PDFs (sparse text layer): send the PDF as base64 to Claude's vision.
 */

// Real syllabi run past the old 30k-char / 20-page caps (Queen's PSYC 251 is
// 52k chars over 17 pages; U of T ECO101 is 38 slides), and the cut-off pages
// held grading rules, bonus terms and exam dates. 150k chars ≈ 38k tokens is
// still a small Haiku request; anything longer is flagged, never silently cut.
export const MAX_TEXT_CHARS = 150_000;

export type ExtractedContent =
  | { kind: "text"; text: string; pages?: number; truncated?: boolean }
  | { kind: "pdf"; dataBase64: string; mediaType: "application/pdf" };

function capped(raw: string, pages?: number): ExtractedContent {
  const text = raw.replace(/\f/g, "");
  const truncated = text.length > MAX_TEXT_CHARS;
  if (truncated) console.warn(`[parser] syllabus text is ${text.length} chars; reading the first ${MAX_TEXT_CHARS}`);
  return { kind: "text", text: text.slice(0, MAX_TEXT_CHARS), pages, truncated };
}

export async function extractContent(
  data: Buffer,
  filename: string
): Promise<ExtractedContent> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";

  if (ext === "txt") {
    return capped(data.toString("utf-8"));
  }

  if (ext === "pdf") {
    return await extractPdf(data);
  }

  // Fallback: treat as text
  return capped(data.toString("utf-8"));
}

// pdf-parse v2 exports a `PDFParse` *class* (not a callable). The old
// `pdfParse(buf)` call signature from v1 throws "pdfParse is not a function",
// which previously got swallowed and silently routed EVERY upload to the
// expensive Claude vision path. Type the class locally so we don't depend on the
// stale v1 `@types/pdf-parse` stub, which still declares the function form.
type PdfParseModule = {
  PDFParse: {
    new (opts: { data: Buffer }): {
      getText(params?: { first?: number }): Promise<{ text: string; pages?: Array<{ text: string; num: number }> }>;
      destroy(): Promise<void>;
    };
    setWorker(src: string): string;
  };
};

/**
 * pdf-parse, set up for a server. pdf.js expects browser drawing classes the moment it loads and a
 * worker file beside it. On Vercel neither is there, so every PDF used to fall back to page images,
 * which cost several times more. Reading text never draws, so empty classes are enough, and the
 * worker comes from the package itself.
 */
function loadPdfParse(): PdfParseModule {
  const g = globalThis as Record<string, unknown>;
  for (const name of ["DOMMatrix", "Path2D", "ImageData"]) g[name] ??= class {};
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdf = require("pdf-parse") as PdfParseModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const worker = require("pdf-parse/worker") as { getData(): string };
  pdf.PDFParse.setWorker(worker.getData());
  return pdf;
}

async function extractPdf(data: Buffer): Promise<ExtractedContent> {
  try {
    const { PDFParse } = loadPdfParse();
    const parser = new PDFParse({ data });
    let text = "";
    let pageCount: number | undefined;
    try {
      // Every page: grading rules, bonus terms and exam dates often sit on the
      // later pages. Each page is marked "[Page N]" (after a form feed, which
      // cleanText uses to count pages) so the model can cite where a fact is.
      const result = await parser.getText();
      const pages = result.pages ?? [];
      pageCount = pages.length || undefined;
      text = pages.length
        ? pages.map((p) => `\f[Page ${p.num}]\n${p.text}`).join("\n")
        : result.text || "";
    } finally {
      await parser.destroy();
    }

    // If there's meaningful text (>200 chars), use text path (cheaper + faster)
    if (text.trim().length > 200) {
      const { cleanText } = await import("./clean");
      return capped(cleanText(text), pageCount);
    }
  } catch (err) {
    // Genuinely-scanned PDF, or a real extraction regression — fall back to
    // Claude's native PDF vision. Warn (don't swallow) so a regression here is
    // visible instead of quietly making every parse slow and expensive.
    console.warn(
      `[parser] PDF text extraction failed, using vision path: ${err instanceof Error ? err.message : err}`
    );
  }

  // Scanned PDF: send raw bytes to Claude's native PDF reader
  const base64 = data.toString("base64");
  return { kind: "pdf", dataBase64: base64, mediaType: "application/pdf" };
}
