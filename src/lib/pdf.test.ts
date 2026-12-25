import { describe, expect, it, vi } from "vitest";
import { MAX_FILE_SIZE_BYTES, MAX_PAGES, readPdf, validateFile } from "./pdf";

function createMinimalPdf(
  pageStreams: readonly string[],
  options?: { leadingBytes?: string; encrypt?: boolean },
): Uint8Array {
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject("");
  const pagesId = addObject("");
  const fontId = addObject(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );

  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentLength = Buffer.byteLength(stream, "latin1");
    const contentId = addObject(
      `<< /Length ${contentLength} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  let encryptRef = "";
  if (options?.encrypt) {
    const padding = "0".repeat(64);
    const encryptId = addObject(
      `<< /Filter /Standard /V 1 /R 2 /O <${padding}> /U <${padding}> /P -4 >>`,
    );
    encryptRef = ` /Encrypt ${encryptId} 0 R`;
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  const prefix = `${options?.leadingBytes ?? ""}%PDF-1.4\n`;
  let body = prefix;
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${i + 1} 0 obj\n${objects[i] ?? ""}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    const offset = String(offsets[i] ?? 0).padStart(10, "0");
    body += `${offset} 00000 n \n`;
  }

  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R${encryptRef} /ID [<0123456789ABCDEF0123456789ABCDEF> <0123456789ABCDEF0123456789ABCDEF>] >>\n`;
  body += `startxref\n${xrefOffset}\n%%EOF\n`;

  return Uint8Array.from(Buffer.from(body, "latin1"));
}

function pdfTextStream(
  runs: readonly { x: number; y: number; size?: number; text: string }[],
): string {
  const escaped = (value: string): string =>
    value
      .replaceAll("\\", "\\\\")
      .replaceAll("(", "\\(")
      .replaceAll(")", "\\)");

  const lines = runs.map((run) => {
    const size = run.size ?? 10;
    return `BT /F1 ${size} Tf 1 0 0 1 ${run.x} ${run.y} Tm (${escaped(run.text)}) Tj ET`;
  });
  return lines.join("\n");
}

function makeFile(
  bytes: Uint8Array,
  name = "sample.pdf",
  type = "application/pdf",
): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], name, { type });
}

function makeSizedFile(
  size: number,
  name = "sample.pdf",
  type = "application/pdf",
): File {
  const file = new File([new Uint8Array(0)], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("validateFile", () => {
  it("accepts a valid PDF file with standard MIME type or empty MIME type", () => {
    expect(() =>
      validateFile(makeSizedFile(1024, "raport.pdf", "application/pdf")),
    ).not.toThrow();
    expect(() =>
      validateFile(makeSizedFile(1024, "RAPORT.PDF", "")),
    ).not.toThrow();
  });

  it("accepts a file with exact maximum allowed size", () => {
    expect(() =>
      validateFile(
        makeSizedFile(MAX_FILE_SIZE_BYTES, "limit.pdf", "application/pdf"),
      ),
    ).not.toThrow();
  });

  it("rejects files exceeding 10 000 000 bytes with a Polish error", () => {
    expect(() =>
      validateFile(
        makeSizedFile(MAX_FILE_SIZE_BYTES + 1, "duzy.pdf", "application/pdf"),
      ),
    ).toThrow(/10 000 000/);
  });

  it("rejects empty files with a Polish error", () => {
    expect(() =>
      validateFile(makeSizedFile(0, "pusty.pdf", "application/pdf")),
    ).toThrow(/pusty/i);
  });

  it("rejects non-PDF extensions and mismatched MIME types", () => {
    expect(() =>
      validateFile(makeSizedFile(100, "notatka.txt", "application/pdf")),
    ).toThrow(/wyłącznie pliki PDF/i);
    expect(() =>
      validateFile(makeSizedFile(100, "obraz.pdf", "image/png")),
    ).toThrow(/wyłącznie pliki PDF/i);
  });
});

describe("readPdf", () => {
  it("rejects files missing the %PDF- header", async () => {
    const fakePdf = makeFile(new TextEncoder().encode("To nie jest PDF."));
    const controller = new AbortController();

    await expect(readPdf(fakePdf, vi.fn(), controller.signal)).rejects.toThrow(
      /nagłówka %PDF-/i,
    );
  });

  it("rejects files where %PDF- appears after byte 1024", async () => {
    const padding = " ".repeat(1025);
    const bytes = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Test" }])],
      {
        leadingBytes: padding,
      },
    );
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(bytes), vi.fn(), controller.signal),
    ).rejects.toThrow(/nagłówka %PDF-/i);
  });

  it("accepts a valid PDF with leading whitespace before %PDF- within first 1024 bytes", async () => {
    const bytes = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Start" }])],
      {
        leadingBytes: "  \n",
      },
    );
    const controller = new AbortController();

    const result = await readPdf(makeFile(bytes), vi.fn(), controller.signal);
    expect(result.pages).toBe(1);
    expect(result.text).toContain("--- Strona 1 ---");
    expect(result.text).toContain("Start");
  });

  it("preserves table columns with tabs, kerning splits, and paragraph gaps", async () => {
    const stream = pdfTextStream([
      { x: 50, y: 760, size: 12, text: "Raport" },
      { x: 50, y: 720, size: 10, text: "Nazwa" },
      { x: 200, y: 720, size: 10, text: "Kwota" },
      { x: 320, y: 720, size: 10, text: "Waluta" },
      { x: 50, y: 706, size: 10, text: "Po" },
      { x: 62, y: 706, size: 10, text: "zycja" },
      { x: 200, y: 706, size: 10, text: "100" },
      { x: 320, y: 706, size: 10, text: "PLN" },
    ]);
    const file = makeFile(createMinimalPdf([stream]));
    const onPage = vi.fn();
    const controller = new AbortController();

    const result = await readPdf(file, onPage, controller.signal);

    expect(result.pages).toBe(1);
    expect(result.emptyPages).toEqual([]);
    expect(result.text).toBe(
      "--- Strona 1 ---\nRaport\n\nNazwa\tKwota\tWaluta\nPozycja\t100\tPLN",
    );
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(onPage).toHaveBeenCalledWith(1, 1);
  });

  it("reports partially empty pages while preserving page markers", async () => {
    const bytes = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Pierwsza" }]),
      "",
      pdfTextStream([{ x: 50, y: 750, text: "Trzecia" }]),
    ]);
    const onPage = vi.fn();
    const controller = new AbortController();

    const result = await readPdf(makeFile(bytes), onPage, controller.signal);

    expect(result.pages).toBe(3);
    expect(result.emptyPages).toEqual([2]);
    expect(result.text).toContain("--- Strona 1 ---\nPierwsza");
    expect(result.text).toContain("--- Strona 2 ---");
    expect(result.text).toContain("--- Strona 3 ---\nTrzecia");
    expect(onPage.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("throws a Polish error for scanned PDFs without any text layer", async () => {
    const bytes = createMinimalPdf(["", "   "]);
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(bytes), vi.fn(), controller.signal),
    ).rejects.toThrow(/warstwy tekstowej/i);
  });

  it("throws a Polish error for password-protected PDFs", async () => {
    const bytes = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Tajne" }])],
      {
        encrypt: true,
      },
    );
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(bytes), vi.fn(), controller.signal),
    ).rejects.toThrow(/chroniony hasłem/i);
  });

  it("throws a Polish error for corrupted PDFs", async () => {
    const corrupted = new TextEncoder().encode("%PDF-1.4\n1 0 obj << broken");
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(corrupted), vi.fn(), controller.signal),
    ).rejects.toThrow(/uszkodzony/i);
  });

  it("rejects PDFs exceeding 200 pages", async () => {
    const pages = Array.from({ length: MAX_PAGES + 1 }, () => "");
    const bytes = createMinimalPdf(pages);
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(bytes), vi.fn(), controller.signal),
    ).rejects.toThrow(/201 stron.*200 stron/);
  });

  it("rejects PDFs whose extracted text exceeds 180 000 characters", async () => {
    const line = "A".repeat(80);
    const linesPerPage = 130;
    const runs = Array.from({ length: linesPerPage }, (_, row) => ({
      x: 10,
      y: 780 - row * 5.8,
      size: 5,
      text: line,
    }));
    const pageStream = pdfTextStream(runs);
    const pages = Array.from({ length: 19 }, () => pageStream);
    const bytes = createMinimalPdf(pages);
    const controller = new AbortController();

    await expect(
      readPdf(makeFile(bytes), vi.fn(), controller.signal),
    ).rejects.toThrow(/180 000 znaków/);
  });

  it("aborts immediately when AbortSignal is already aborted", async () => {
    const bytes = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Test" }]),
    ]);
    const controller = new AbortController();
    controller.abort();
    const onPage = vi.fn();

    await expect(
      readPdf(makeFile(bytes), onPage, controller.signal),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(onPage).not.toHaveBeenCalled();
  });

  it("aborts mid-document when AbortSignal triggers inside onPage", async () => {
    const bytes = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Strona 1" }]),
      pdfTextStream([{ x: 50, y: 750, text: "Strona 2" }]),
      pdfTextStream([{ x: 50, y: 750, text: "Strona 3" }]),
    ]);
    const controller = new AbortController();
    const onPage = vi.fn((page: number) => {
      if (page === 1) {
        controller.abort();
      }
    });

    await expect(
      readPdf(makeFile(bytes), onPage, controller.signal),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(onPage).toHaveBeenCalledWith(1, 3);
  });
});
