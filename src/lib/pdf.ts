/// <reference types="vite/client" />

import {
  stripControlChars,
  assertNotAborted,
  createAbortError,
  raceWithAbort,
} from "./reading";
import type { PDFDocumentLoadingTask, PDFPageProxy } from "pdfjs-dist";

export const MAX_FILE_SIZE_BYTES = 10_000_000;
export const MAX_PAGES = 200;
export const MAX_TEXT_CHARS = 180_000;

const PDF_HEADER_SCAN_LIMIT = 1024;
const PDF_HEADER_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"
const MAX_OCR_PAGES = 6;
const ROW_Y_TOLERANCE_RATIO = 0.45;
const WORD_GAP_RATIO = 0.15;
const COLUMN_GAP_RATIO = 1.2;
const PARAGRAPH_GAP_RATIO = 1.9;
const DEFAULT_FONT_SIZE = 10;
const INVISIBLE_CHARS_RE = /[\u200B-\u200D\uFEFF]/g;
const POLISH_DIACRITICS_RE = /[ąćęłńóśźż]/iu;
const ALLOWED_MIME_TYPES = new Set([
  "",
  "application/pdf",
  "application/x-pdf",
]);

export interface ReadPdfResult {
  pages: number;
  text: string;
  emptyPages: number[];
  ocrPages: number[];
}

type TextContentItem = Awaited<
  ReturnType<PDFPageProxy["getTextContent"]>
>["items"][number];

interface TextItemLike {
  str: string;
  transform: readonly unknown[];
  width: number;
  height: number;
}

interface PositionedItem {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

interface TextRow {
  anchorY: number;
  anchorFontSize: number;
  maxFontSize: number;
  items: PositionedItem[];
}

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

class PdfValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfValidationError";
  }
}

export function validateFile(file: File): void {
  if (file.name.trim().length > 512)
    throw new PdfValidationError(
      "Nazwa pliku jest za długa. Skróć ją do 512 znaków.",
    );
  const hasPdfExtension = file.name.trim().toLowerCase().endsWith(".pdf");
  const normalizedMime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const hasValidMime = ALLOWED_MIME_TYPES.has(normalizedMime);

  if (!hasPdfExtension || !hasValidMime) {
    throw new PdfValidationError("Obsługiwane są wyłącznie pliki PDF (.pdf).");
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new PdfValidationError("Wybrany plik PDF jest pusty.");
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new PdfValidationError(
      "Plik PDF przekracza maksymalny rozmiar 10 000 000 bajtów.",
    );
  }
}

function isNodeRuntime(): boolean {
  const proc = (globalThis as { process?: { versions?: { node?: string } } })
    .process;
  return typeof proc?.versions?.node === "string";
}

export async function loadPdfjs(): Promise<PdfjsModule> {
  // Use the legacy build so environments lacking ES2025 helpers (e.g. Node 22 Promise.try) work identically.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  // Skip ?url worker assignment in Node so PDF.js uses its bundled fake worker for tests.
  if (!isNodeRuntime() && !pdfjs.GlobalWorkerOptions.workerSrc) {
    const workerModule =
      await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  }

  return pdfjs;
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, PDF_HEADER_SCAN_LIMIT);
  const maxStart = limit - PDF_HEADER_BYTES.length - 1;

  for (let i = 0; i <= maxStart; i += 1) {
    let matches = true;
    for (let j = 0; j < PDF_HEADER_BYTES.length; j += 1) {
      if (bytes[i + j] !== PDF_HEADER_BYTES[j]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      const versionDigit = bytes[i + PDF_HEADER_BYTES.length];
      if (
        versionDigit !== undefined &&
        versionDigit >= 0x30 &&
        versionDigit <= 0x39
      ) {
        return true;
      }
    }
  }

  return false;
}

function getErrorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const candidate = (error as { name: unknown }).name;
    return typeof candidate === "string" ? candidate : undefined;
  }
  return undefined;
}

function mapPdfError(error: unknown, signal: AbortSignal): Error {
  if (error instanceof PdfValidationError) {
    return error;
  }

  const name = getErrorName(error);
  if (signal.aborted || name === "AbortError" || name === "AbortException") {
    return createAbortError(signal);
  }

  if (name === "PasswordException") {
    return new Error(
      "Ten plik PDF jest chroniony hasłem i nie można go odczytać.",
    );
  }

  if (name === "InvalidPDFException") {
    return new Error("Plik PDF jest uszkodzony lub ma nieprawidłowy format.");
  }

  if (name === "FormatError") {
    return new Error(
      "Nieprawidłowa struktura pliku PDF. Plik może być uszkodzony.",
    );
  }

  if (name === "ResponseException" || name === "UnknownErrorException") {
    return new Error(
      "Nie udało się odczytać pliku PDF. Plik może być uszkodzony lub nieobsługiwany.",
    );
  }

  return new Error("Nie udało się odczytać pliku PDF.");
}

function isTextItem(
  item: TextContentItem,
): item is TextContentItem & TextItemLike {
  return "str" in item && typeof item.str === "string";
}

function getFiniteNumber(
  values: readonly unknown[],
  index: number,
  fallback: number,
): number {
  const value = values[index];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

type ViewportTransform = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];

function getViewportTransform(page: PDFPageProxy): ViewportTransform | null {
  try {
    const raw = page.getViewport({ scale: 1 }).transform;
    if (!Array.isArray(raw) || raw.length < 6) {
      return null;
    }
    const a = raw[0];
    const b = raw[1];
    const c = raw[2];
    const d = raw[3];
    const e = raw[4];
    const f = raw[5];
    if (
      typeof a !== "number" ||
      typeof b !== "number" ||
      typeof c !== "number" ||
      typeof d !== "number" ||
      typeof e !== "number" ||
      typeof f !== "number" ||
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      !Number.isFinite(c) ||
      !Number.isFinite(d) ||
      !Number.isFinite(e) ||
      !Number.isFinite(f) ||
      a * d - b * c === 0
    ) {
      return null;
    }
    return [a, b, c, d, e, f];
  } catch {
    return null;
  }
}

function toPositionedItem(
  item: TextItemLike,
  viewportTransform: ViewportTransform | null,
): PositionedItem | null {
  const cleaned = stripControlChars(item.str);
  if (cleaned.replace(INVISIBLE_CHARS_RE, "").trim().length === 0) {
    return null;
  }

  const transform: readonly unknown[] = Array.isArray(item.transform)
    ? item.transform
    : [];
  const scaleA = getFiniteNumber(transform, 0, 0);
  const scaleB = getFiniteNumber(transform, 1, 0);
  const scaleC = getFiniteNumber(transform, 2, 0);
  const scaleD = getFiniteNumber(transform, 3, 0);
  const rawX = getFiniteNumber(transform, 4, 0);
  const rawY = getFiniteNumber(transform, 5, 0);

  // Project PDF user space into upright viewport coordinates so /Rotate 90/180/270 pages keep rows intact.
  let x = rawX;
  let y = rawY;
  if (viewportTransform !== null) {
    const [a, b, c, d, e, f] = viewportTransform;
    x = a * rawX + c * rawY + e;
    y = -(b * rawX + d * rawY + f);
  }

  const verticalScale = Math.hypot(scaleC, scaleD);
  const horizontalScale = Math.hypot(scaleA, scaleB);
  const fallbackHeight =
    typeof item.height === "number" &&
    Number.isFinite(item.height) &&
    item.height > 0
      ? item.height
      : DEFAULT_FONT_SIZE;
  const fontSize =
    verticalScale > 0
      ? verticalScale
      : horizontalScale > 0
        ? horizontalScale
        : fallbackHeight;

  const width =
    typeof item.width === "number" &&
    Number.isFinite(item.width) &&
    item.width >= 0
      ? item.width
      : 0;

  return { text: cleaned, x, y, width, fontSize };
}

function joinRowItems(items: readonly PositionedItem[]): string {
  if (items.length === 0) {
    return "";
  }

  const sorted = [...items].sort((a, b) => a.x - b.x || b.y - a.y);
  const first = sorted[0];
  if (!first) {
    return "";
  }

  let line = first.text.trimStart();
  let previousFontSize = first.fontSize;
  let previousRight = first.x + first.width;

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    if (!current) {
      continue;
    }

    const gap = current.x - previousRight;
    const refFontSize = Math.max(previousFontSize, current.fontSize, 1);

    if (gap >= refFontSize * COLUMN_GAP_RATIO) {
      line = `${line.trimEnd()}\t${current.text.trimStart()}`;
    } else {
      const prevEndsWithSpace = /\s$/.test(line);
      const currStartsWithSpace = /^\s/.test(current.text);
      if (
        prevEndsWithSpace ||
        currStartsWithSpace ||
        gap >= refFontSize * WORD_GAP_RATIO
      ) {
        line = `${line.trimEnd()} ${current.text.trimStart()}`;
      } else {
        line = `${line}${current.text}`;
      }
    }

    previousFontSize = current.fontSize;
    previousRight = Math.max(previousRight, current.x + current.width);
  }

  return line.trimEnd();
}

function extractPageText(
  items: readonly TextContentItem[],
  viewportTransform: ViewportTransform | null = null,
): string {
  const positioned: PositionedItem[] = [];
  for (const item of items) {
    if (!isTextItem(item)) {
      continue;
    }
    const converted = toPositionedItem(item, viewportTransform);
    if (converted !== null) {
      positioned.push(converted);
    }
  }

  if (positioned.length === 0) {
    return "";
  }

  // Group after sorting by Y descending so nearby baselines cluster deterministically in O(n log n).
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: TextRow[] = [];
  for (const item of positioned) {
    const activeRow = rows[rows.length - 1];
    if (
      activeRow &&
      Math.abs(activeRow.anchorY - item.y) <=
        Math.max(activeRow.anchorFontSize, item.fontSize) *
          ROW_Y_TOLERANCE_RATIO
    ) {
      activeRow.items.push(item);
      if (item.fontSize > activeRow.maxFontSize) {
        activeRow.maxFontSize = item.fontSize;
      }
    } else {
      rows.push({
        anchorY: item.y,
        anchorFontSize: item.fontSize,
        maxFontSize: item.fontSize,
        items: [item],
      });
    }
  }

  const lines: { text: string; row: TextRow }[] = [];
  for (const row of rows) {
    const text = joinRowItems(row.items);
    if (text.length > 0) {
      lines.push({ text, row });
    }
  }

  if (lines.length === 0) {
    return "";
  }

  const firstLine = lines[0];
  if (!firstLine) {
    return "";
  }

  const parts: string[] = [firstLine.text];
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1];
    const curr = lines[i];
    if (!prev || !curr) {
      continue;
    }
    const yGap = prev.row.anchorY - curr.row.anchorY;
    const refFontSize = Math.max(prev.row.maxFontSize, curr.row.maxFontSize, 1);
    const separator = yGap > refFontSize * PARAGRAPH_GAP_RATIO ? "\n\n" : "\n";
    parts.push(separator, curr.text);
  }

  return parts.join("");
}

export async function readPdf(
  file: File,
  onPage: (page: number, total: number) => void,
  signal: AbortSignal,
  onScan?: (page: number) => void,
): Promise<ReadPdfResult> {
  let scanner: Awaited<ReturnType<typeof import("./ocr").scanner>> | undefined;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  const ocrPages: number[] = [];

  const onAbort = (): void => {
    if (loadingTask !== null) {
      void loadingTask.destroy().catch(() => undefined);
    }
    if (scanner !== undefined) {
      void scanner.close().catch(() => undefined);
    }
  };

  signal.addEventListener("abort", onAbort, { once: true });

  try {
    assertNotAborted(signal);
    validateFile(file);

    const buffer = await raceWithAbort(file.arrayBuffer(), signal);
    assertNotAborted(signal);

    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength <= 0) {
      throw new PdfValidationError("Wybrany plik PDF jest pusty.");
    }
    if (bytes.byteLength > MAX_FILE_SIZE_BYTES) {
      throw new PdfValidationError(
        "Plik PDF przekracza maksymalny rozmiar 10 000 000 bajtów.",
      );
    }
    if (!hasPdfHeader(bytes)) {
      throw new PdfValidationError(
        "Nieprawidłowy plik PDF: brak wymaganego nagłówka %PDF-.",
      );
    }

    const pdfjs = await raceWithAbort(loadPdfjs(), signal);
    assertNotAborted(signal);

    loadingTask = pdfjs.getDocument({
      data: bytes,
      verbosity: pdfjs.VerbosityLevel.ERRORS,
    });

    const document = await raceWithAbort(loadingTask.promise, signal, () => {
      if (loadingTask !== null) {
        void loadingTask.destroy().catch(() => undefined);
      }
    });
    assertNotAborted(signal);

    const totalPages = document.numPages;
    if (totalPages <= 0) {
      throw new PdfValidationError("Plik PDF nie zawiera żadnych stron.");
    }

    if (totalPages > MAX_PAGES) {
      throw new PdfValidationError(
        `Plik PDF ma ${totalPages} stron, a maksymalny dopuszczalny limit to ${MAX_PAGES} stron.`,
      );
    }

    const sections: string[] = [];
    const emptyPages: number[] = [];
    let totalChars = 0;
    let damagedPages = 0;
    let firstPageError: unknown = null;
    let ocrAttempts = 0;
    let ocrUnavailable = false;

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      assertNotAborted(signal);

      let page: PDFPageProxy | null = null;
      let pageText = "";
      let pageHadError = false;

      try {
        page = await raceWithAbort(document.getPage(pageNumber), signal);
      } catch (error: unknown) {
        assertNotAborted(signal);
        pageHadError = true;
        firstPageError ??= error;
      }

      if (page !== null) {
        try {
          assertNotAborted(signal);
          try {
            const content = await raceWithAbort(page.getTextContent(), signal);
            assertNotAborted(signal);
            const viewportTransform = getViewportTransform(page);
            pageText = extractPageText(content.items, viewportTransform);
          } catch (error: unknown) {
            assertNotAborted(signal);
            pageHadError = true;
            firstPageError ??= error;
          }

          if (
            !pageText &&
            onScan &&
            !ocrUnavailable &&
            ocrAttempts < MAX_OCR_PAGES
          ) {
            ocrAttempts += 1;
            onScan(pageNumber);
            assertNotAborted(signal);

            if (!scanner) {
              try {
                const ocrModule = await raceWithAbort(import("./ocr"), signal);
                assertNotAborted(signal);
                // Avoid downloading a second language model when earlier pages establish Polish.
                const isPolish = sections.some((section) =>
                  POLISH_DIACRITICS_RE.test(section),
                );
                scanner = await ocrModule.scanner(isPolish, signal);
              } catch {
                assertNotAborted(signal);
                ocrUnavailable = true;
              }
            }

            if (scanner) {
              try {
                assertNotAborted(signal);
                pageText = await scanner.read(page, signal);
                assertNotAborted(signal);
                if (pageText) {
                  ocrPages.push(pageNumber);
                }
              } catch {
                assertNotAborted(signal);
              }
            }
          }
        } finally {
          try {
            page.cleanup();
          } catch {
            // Ignore cleanup errors on damaged pages.
          }
        }
      }

      if (pageText.length === 0) {
        emptyPages.push(pageNumber);
        if (pageHadError) {
          damagedPages += 1;
        }
      }

      const marker = `--- Strona ${pageNumber} ---`;
      const section = pageText.length > 0 ? `${marker}\n${pageText}` : marker;
      const nextLength =
        sections.length === 0
          ? section.length
          : totalChars + 2 + section.length;

      if (nextLength > MAX_TEXT_CHARS) {
        throw new PdfValidationError(
          "Tekst w pliku PDF przekracza maksymalny limit 180 000 znaków.",
        );
      }

      sections.push(section);
      totalChars = nextLength;
      onPage(pageNumber, totalPages);
      assertNotAborted(signal);
    }

    if (emptyPages.length === totalPages) {
      if (damagedPages === totalPages && firstPageError !== null) {
        throw firstPageError;
      }
      throw new PdfValidationError(
        "Plik PDF nie zawiera warstwy tekstowej (prawdopodobnie jest to skan). Nie udało się rozpoznać tekstu.",
      );
    }

    return {
      pages: totalPages,
      text: sections.join("\n\n"),
      emptyPages,
      ocrPages,
    };
  } catch (error: unknown) {
    throw mapPdfError(error, signal);
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (scanner !== undefined) {
      await scanner.close().catch(() => undefined);
    }
    if (loadingTask !== null) {
      await loadingTask.destroy().catch(() => undefined);
    }
  }
}
