import { afterEach, describe, expect, it, vi } from "vitest";
import type { OcrScanner } from "./ocr";
import {
  MAX_FILE_SIZE_BYTES,
  MAX_PAGES,
  MAX_TEXT_CHARS,
  readPdf,
  validateFile,
} from "./pdf";

type ScannerMock = (
  polish: boolean,
  signal?: AbortSignal,
) => Promise<OcrScanner>;

let scannerMockImpl: ScannerMock | null = null;
const scannerMockSpy = vi.fn<ScannerMock>(async (polish, signal) => {
  if (scannerMockImpl === null) {
    throw new Error("OCR wymaga środowiska przeglądarki.");
  }
  return scannerMockImpl(polish, signal);
});

vi.mock("./ocr", () => ({
  scanner: (polish: boolean, signal?: AbortSignal) =>
    scannerMockSpy(polish, signal),
}));

afterEach(() => {
  scannerMockImpl = null;
  scannerMockSpy.mockClear();
});

function createMinimalPdf(
  pageStreams: readonly string[],
  options?: {
    leadingBytes?: string;
    encrypt?: boolean;
    rotate?: number;
    trailingCommentBytes?: number;
  },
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

  const rotateEntry =
    typeof options?.rotate === "number" ? ` /Rotate ${options.rotate}` : "";
  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentLength = Buffer.byteLength(stream, "latin1");
    const contentId = addObject(
      `<< /Length ${contentLength} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792]${rotateEntry} /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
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

  const baseBytes = Uint8Array.from(Buffer.from(body, "latin1"));
  if (!options?.trailingCommentBytes) {
    return baseBytes;
  }

  const totalSize = baseBytes.byteLength + options.trailingCommentBytes;
  const padded = new Uint8Array(totalSize);
  padded.set(baseBytes, 0);
  // Fill trailing padding with PDF comment bytes (% followed by spaces).
  padded[baseBytes.byteLength] = 0x25;
  padded.fill(0x20, baseBytes.byteLength + 1);
  return padded;
}

function createRawPdf(objects: readonly string[], rootId = 1): Uint8Array {
  let body = "%PDF-1.4\n";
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

  body += `trailer\n<< /Size ${objects.length + 1} /Root ${rootId} 0 R >>\n`;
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

  it("accepts legacy application/x-pdf and parameterized PDF MIME types and rejects non-finite sizes", () => {
    expect(() =>
      validateFile(makeSizedFile(1024, "raport.pdf", "application/x-pdf")),
    ).not.toThrow();
    expect(() =>
      validateFile(
        makeSizedFile(1024, "raport.pdf", "application/pdf; charset=binary"),
      ),
    ).not.toThrow();
    expect(() =>
      validateFile(makeSizedFile(Number.NaN, "raport.pdf", "application/pdf")),
    ).toThrow(/pusty/i);
    expect(() =>
      validateFile(
        makeSizedFile(
          Number.POSITIVE_INFINITY,
          "raport.pdf",
          "application/pdf",
        ),
      ),
    ).toThrow(/pusty/i);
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

  it("aborts cleanly when AbortSignal triggers on the final page inside onPage", async () => {
    const bytes = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Jedyna strona" }]),
    ]);
    const controller = new AbortController();
    const onPage = vi.fn(() => {
      controller.abort();
    });

    await expect(
      readPdf(makeFile(bytes), onPage, controller.signal),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(onPage).toHaveBeenCalledTimes(1);
  });

  it("aborts while file.arrayBuffer() is pending and maps arrayBuffer errors without TypeError", async () => {
    const pendingFile = makeSizedFile(100, "slow.pdf", "application/pdf");
    pendingFile.arrayBuffer = () => new Promise<ArrayBuffer>(() => undefined);
    const controller = new AbortController();

    const promise = readPdf(pendingFile, vi.fn(), controller.signal);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });

    const brokenFile = makeSizedFile(100, "unreadable.pdf", "application/pdf");
    brokenFile.arrayBuffer = async () => {
      throw new TypeError("Failed to read file");
    };
    const error = await readPdf(
      brokenFile,
      vi.fn(),
      new AbortController().signal,
    ).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(
      /Nie udało się odczytać pliku PDF/,
    );
  });

  it("enforces actual buffer size even when File.size metadata disagrees", async () => {
    const zeroBufferFile = makeSizedFile(1024, "empty-body.pdf");
    await expect(
      readPdf(zeroBufferFile, vi.fn(), new AbortController().signal),
    ).rejects.toThrow(/pusty/i);

    const oversizedFile = makeSizedFile(1024, "spoofed-large.pdf");
    oversizedFile.arrayBuffer = async () =>
      new ArrayBuffer(MAX_FILE_SIZE_BYTES + 1);
    await expect(
      readPdf(oversizedFile, vi.fn(), new AbortController().signal),
    ).rejects.toThrow(/10 000 000/);
  });

  it("handles %PDF- header scan boundary at bytes 1018 (valid) and 1019 (invalid)", async () => {
    const validBoundary = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Granica" }])],
      { leadingBytes: " ".repeat(1018) },
    );
    const result = await readPdf(
      makeFile(validBoundary),
      vi.fn(),
      new AbortController().signal,
    );
    expect(result.text).toContain("Granica");

    const invalidBoundary = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Za daleko" }])],
      { leadingBytes: " ".repeat(1019) },
    );
    await expect(
      readPdf(makeFile(invalidBoundary), vi.fn(), new AbortController().signal),
    ).rejects.toThrow(/nagłówka %PDF-/i);
  });

  it("rejects zero-page PDFs with a Polish validation error", async () => {
    const zeroPages = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [] /Count 0 >>",
    ]);

    await expect(
      readPdf(makeFile(zeroPages), vi.fn(), new AbortController().signal),
    ).rejects.toThrow(/nie zawiera żadnych stron/i);
  });

  it("recovers valid pages when another page has a broken FlateDecode stream or corrupted page object", async () => {
    const s1 = pdfTextStream([{ x: 50, y: 750, text: "Strona 1 OK" }]);
    const s3 = pdfTextStream([{ x: 50, y: 750, text: "Strona 3 OK" }]);
    const brokenFlate = "NOT_VALID_ZLIB_DATA_XXXXXX";

    const flatePdf = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
      `<< /Length ${s1.length} >>\nstream\n${s1}\nendstream`,
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>",
      `<< /Length ${brokenFlate.length} /Filter /FlateDecode >>\nstream\n${brokenFlate}\nendstream`,
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 9 0 R >>",
      `<< /Length ${s3.length} >>\nstream\n${s3}\nendstream`,
    ]);

    const flateResult = await readPdf(
      makeFile(flatePdf),
      vi.fn(),
      new AbortController().signal,
    );
    expect(flateResult.pages).toBe(3);
    expect(flateResult.emptyPages).toEqual([2]);
    expect(flateResult.text).toContain("Strona 1 OK");
    expect(flateResult.text).toContain("Strona 3 OK");

    const brokenKidPdf = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
      `<< /Length ${s1.length} >>\nstream\n${s1}\nendstream`,
      "null",
    ]);

    const kidResult = await readPdf(
      makeFile(brokenKidPdf),
      vi.fn(),
      new AbortController().signal,
    );
    expect(kidResult.pages).toBe(2);
    expect(kidResult.emptyPages).toEqual([2]);
    expect(kidResult.text).toContain("Strona 1 OK");
  });

  it("reports corruption instead of scanned-PDF message when all pages fail to parse", async () => {
    const allDamagedPdf = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "null",
    ]);

    await expect(
      readPdf(makeFile(allDamagedPdf), vi.fn(), new AbortController().signal),
    ).rejects.toThrow(/uszkodzony/i);
  });

  it("preserves upright table rows and columns on rotated pages (/Rotate 90, 180, 270)", async () => {
    const rot90Stream = [
      "BT /F1 12 Tf",
      "0 1 -1 0 100 50 Tm (Faktura) Tj",
      "0 1 -1 0 100 130 Tm (VAT) Tj",
      "0 1 -1 0 120 50 Tm (Kwota) Tj",
      "0 1 -1 0 120 130 Tm (500) Tj",
      "ET",
    ].join("\n");
    const rot90 = await readPdf(
      makeFile(createMinimalPdf([rot90Stream], { rotate: 90 })),
      vi.fn(),
      new AbortController().signal,
    );
    expect(rot90.text).toBe("--- Strona 1 ---\nFaktura\tVAT\nKwota\t500");

    const rot180Stream = [
      "BT /F1 12 Tf",
      "-1 0 0 -1 550 100 Tm (Faktura) Tj",
      "-1 0 0 -1 450 100 Tm (VAT) Tj",
      "-1 0 0 -1 550 120 Tm (Kwota) Tj",
      "-1 0 0 -1 450 120 Tm (500) Tj",
      "ET",
    ].join("\n");
    const rot180 = await readPdf(
      makeFile(createMinimalPdf([rot180Stream], { rotate: 180 })),
      vi.fn(),
      new AbortController().signal,
    );
    expect(rot180.text).toBe("--- Strona 1 ---\nFaktura\tVAT\nKwota\t500");

    const rot270Stream = [
      "BT /F1 12 Tf",
      "0 -1 1 0 500 700 Tm (Faktura) Tj",
      "0 -1 1 0 500 620 Tm (VAT) Tj",
      "0 -1 1 0 480 700 Tm (Kwota) Tj",
      "0 -1 1 0 480 620 Tm (500) Tj",
      "ET",
    ].join("\n");
    const rot270 = await readPdf(
      makeFile(createMinimalPdf([rot270Stream], { rotate: 270 })),
      vi.fn(),
      new AbortController().signal,
    );
    expect(rot270.text).toBe("--- Strona 1 ---\nFaktura\tVAT\nKwota\t500");
  });

  it("treats control-only pages as empty and keeps monotonic right edge for overlapping runs", async () => {
    const controlOnly =
      "BT /F1 10 Tf 1 0 0 1 50 750 Tm (\\000\\001\\002) Tj ET";
    const overlapStream = pdfTextStream([
      { x: 50, y: 750, size: 10, text: "WartoscKoncowa" },
      { x: 52, y: 750, size: 10, text: "." },
      { x: 130, y: 750, size: 10, text: "PLN" },
    ]);

    const result = await readPdf(
      makeFile(createMinimalPdf([controlOnly, overlapStream])),
      vi.fn(),
      new AbortController().signal,
    );
    expect(result.emptyPages).toEqual([1]);
    expect(result.text).toContain("WartoscKoncowa. PLN");
  });

  it("reads an exact 200-page PDF and an exact 10 000 000 byte PDF without errors", async () => {
    const twoHundredPages = Array.from({ length: MAX_PAGES }, (_, index) =>
      pdfTextStream([{ x: 50, y: 750, text: `P${index + 1}` }]),
    );
    const onPage = vi.fn();
    const pagesResult = await readPdf(
      makeFile(createMinimalPdf(twoHundredPages)),
      onPage,
      new AbortController().signal,
    );
    expect(pagesResult.pages).toBe(MAX_PAGES);
    expect(pagesResult.emptyPages).toEqual([]);
    expect(onPage).toHaveBeenCalledTimes(MAX_PAGES);
    expect(onPage).toHaveBeenLastCalledWith(MAX_PAGES, MAX_PAGES);

    const baseLarge = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Duzy plik 10 MB" }]),
    ]);
    const exact10Mb = createMinimalPdf(
      [pdfTextStream([{ x: 50, y: 750, text: "Duzy plik 10 MB" }])],
      { trailingCommentBytes: MAX_FILE_SIZE_BYTES - baseLarge.byteLength },
    );
    expect(exact10Mb.byteLength).toBe(MAX_FILE_SIZE_BYTES);

    const largeResult = await readPdf(
      makeFile(exact10Mb, "10mb.pdf"),
      vi.fn(),
      new AbortController().signal,
    );
    expect(largeResult.pages).toBe(1);
    expect(largeResult.text).toContain("Duzy plik 10 MB");
  });

  it("accepts exact MAX_TEXT_CHARS and rejects MAX_TEXT_CHARS + 1 including OCR text", async () => {
    const marker = "--- Strona 1 ---\n";
    const exactPayload = "X".repeat(MAX_TEXT_CHARS - marker.length);
    const closeSpy = vi.fn(async () => undefined);
    scannerMockImpl = async () => ({
      close: closeSpy,
      read: async () => exactPayload,
    });

    const exactResult = await readPdf(
      makeFile(createMinimalPdf([""])),
      vi.fn(),
      new AbortController().signal,
      vi.fn(),
    );
    expect(exactResult.text.length).toBe(MAX_TEXT_CHARS);
    expect(exactResult.ocrPages).toEqual([1]);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    scannerMockImpl = async () => ({
      close: vi.fn(async () => undefined),
      read: async () => `${exactPayload}Y`,
    });
    await expect(
      readPdf(
        makeFile(createMinimalPdf([""])),
        vi.fn(),
        new AbortController().signal,
        vi.fn(),
      ),
    ).rejects.toThrow(/180 000 znaków/);
  });

  it("caps OCR at 6 pages, reuses scanner, handles per-page errors, and detects Polish past page 3", async () => {
    const closeSpy = vi.fn(async () => {
      throw new Error("close failure should not break result");
    });
    const readSpy = vi.fn(async (page: { pageNumber: number }) => {
      if (page.pageNumber === 6) {
        throw new Error("transient render failure");
      }
      return `OCR strona ${page.pageNumber}`;
    });
    scannerMockImpl = async () => ({
      close: closeSpy,
      read: readSpy as OcrScanner["read"],
    });

    // Pages 1..3 have ASCII text, page 4 establishes Polish diacritics via OCR or text, pages 5..12 are empty scans.
    const pdfWith8Scans = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Page 1" }]),
      pdfTextStream([{ x: 50, y: 750, text: "Page 2" }]),
      pdfTextStream([{ x: 50, y: 750, text: "Page 3" }]),
      pdfTextStream([{ x: 50, y: 750, text: "Page 4" }]),
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ]);
    const onScan = vi.fn();

    const result = await readPdf(
      makeFile(pdfWith8Scans),
      vi.fn(),
      new AbortController().signal,
      onScan,
    );

    expect(onScan.mock.calls.map(([p]) => p)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(scannerMockSpy).toHaveBeenCalledTimes(1);
    expect(scannerMockSpy).toHaveBeenCalledWith(false, expect.any(AbortSignal));
    expect(result.ocrPages).toEqual([5, 7, 8, 9, 10]);
    expect(result.emptyPages).toEqual([6, 11, 12]);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Verify Polish diacritics established after page 3 select Polish-only OCR ("ó" = \363 in WinAnsiEncoding).
    scannerMockSpy.mockClear();
    const polishOnPage4Pdf = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R 10 0 R 12 0 R] /Count 5 >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
      "<< /Length 43 >>\nstream\nBT /F1 10 Tf 1 0 0 1 50 750 Tm (Page 1) Tj ET\nendstream",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>",
      "<< /Length 43 >>\nstream\nBT /F1 10 Tf 1 0 0 1 50 750 Tm (Page 2) Tj ET\nendstream",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 9 0 R >>",
      "<< /Length 43 >>\nstream\nBT /F1 10 Tf 1 0 0 1 50 750 Tm (Page 3) Tj ET\nendstream",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 11 0 R >>",
      "<< /Length 50 >>\nstream\nBT /F1 10 Tf 1 0 0 1 50 750 Tm (Protok\\363l) Tj ET\nendstream",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 13 0 R >>",
      "<< /Length 0 >>\nstream\n\nendstream",
    ]);
    scannerMockImpl = async () => ({
      close: async () => undefined,
      read: async () => "Aneks z OCR",
    });

    const polishResult = await readPdf(
      makeFile(polishOnPage4Pdf),
      vi.fn(),
      new AbortController().signal,
      vi.fn(),
    );
    expect(scannerMockSpy).toHaveBeenCalledWith(true, expect.any(AbortSignal));
    expect(polishResult.ocrPages).toEqual([5]);
  });

  it("does not count an unopenable damaged page against the 6-page OCR budget", async () => {
    const readSpy = vi.fn(
      async (page: { pageNumber: number }) => `OCR ${page.pageNumber}`,
    );
    scannerMockImpl = async () => ({
      close: async () => undefined,
      read: readSpy as OcrScanner["read"],
    });

    // Two /Pages subtrees: page 1 is a broken kid reference, pages 2..7 are 6 valid empty pages.
    const pdf = createRawPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 7 >>",
      "<< /Type /Pages /Parent 2 0 R /Kids [5 0 R] /Count 1 >>",
      "<< /Type /Pages /Parent 2 0 R /Kids [6 0 R 7 0 R 8 0 R 9 0 R 10 0 R 11 0 R] /Count 6 >>",
      "null",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
      "<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] >>",
    ]);
    const onScan = vi.fn();

    const result = await readPdf(
      makeFile(pdf),
      vi.fn(),
      new AbortController().signal,
      onScan,
    );

    expect(result.pages).toBe(7);
    expect(result.emptyPages).toEqual([1]);
    expect(result.ocrPages).toEqual([2, 3, 4, 5, 6, 7]);
    expect(onScan.mock.calls.map(([p]) => p)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it("does not retry OCR initialization on subsequent empty pages after init fails", async () => {
    scannerMockImpl = async () => {
      throw new Error("OCR asset unavailable");
    };
    const onScan = vi.fn();
    const bytes = createMinimalPdf([
      pdfTextStream([{ x: 50, y: 750, text: "Naglowek" }]),
      "",
      "",
      "",
    ]);

    const result = await readPdf(
      makeFile(bytes),
      vi.fn(),
      new AbortController().signal,
      onScan,
    );

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(2);
    expect(scannerMockSpy).toHaveBeenCalledTimes(1);
    expect(result.emptyPages).toEqual([2, 3, 4]);
    expect(result.ocrPages).toEqual([]);
  });

  it("aborts immediately during onScan or while scanner.read is pending and closes scanner", async () => {
    const bytes = createMinimalPdf([""]);
    const onScanAbortController = new AbortController();
    const onScanAbort = vi.fn(() => {
      onScanAbortController.abort();
    });

    await expect(
      readPdf(
        makeFile(bytes),
        vi.fn(),
        onScanAbortController.signal,
        onScanAbort,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(scannerMockSpy).not.toHaveBeenCalled();

    const midOcrController = new AbortController();
    const closeSpy = vi.fn(async () => undefined);
    scannerMockImpl = async (_polish, initSignal) => ({
      close: closeSpy,
      read: async (_page, readSignal) =>
        new Promise<string>((_resolve, reject) => {
          const active = readSignal ?? initSignal;
          active?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
          midOcrController.abort();
        }),
    });

    await expect(
      readPdf(makeFile(bytes), vi.fn(), midOcrController.signal, vi.fn()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(closeSpy).toHaveBeenCalled();
  });
});

it("rejects file names outside API limits", () => {
  expect(() => validateFile(new File(["x"], "a".repeat(509) + ".pdf"))).toThrow(
    /512/,
  );
});
