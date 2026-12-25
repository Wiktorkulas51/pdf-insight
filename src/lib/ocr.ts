import {
  stripControlChars,
  assertNotAborted,
  createAbortError,
  raceWithAbort,
} from "./reading";
import { createWorker, OEM } from "tesseract.js";
import type { PDFPageProxy } from "pdfjs-dist";

const MAX_OCR_SCALE = 3;
const TARGET_OCR_MAX_PX = 1750;
const MIN_OCR_CONFIDENCE = 35;
const INVISIBLE_CHARS_RE = /[\u200B-\u200D\uFEFF]/g;

export interface OcrScanner {
  close: () => Promise<void>;
  read: (page: PDFPageProxy, signal?: AbortSignal) => Promise<string>;
}

function resolveOcrRoot(): string {
  if (typeof location === "undefined" || typeof document === "undefined") {
    throw new Error("OCR wymaga środowiska przeglądarki.");
  }
  const rawBase =
    typeof import.meta.env?.BASE_URL === "string" &&
    import.meta.env.BASE_URL.length > 0
      ? import.meta.env.BASE_URL
      : "/";
  const normalizedBase = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  return new URL(`${normalizedBase}ocr/`, location.href).href;
}

export async function scanner(
  polish: boolean,
  initSignal?: AbortSignal,
): Promise<OcrScanner> {
  assertNotAborted(initSignal);
  const root = resolveOcrRoot();

  let abortedDuringInit = false;
  const workerPromise = createWorker(
    polish ? ["pol"] : ["pol", "eng"],
    OEM.LSTM_ONLY,
    {
      workerPath: root + "worker.min.js",
      corePath: root,
      langPath: root,
      workerBlobURL: false,
    },
  );

  // Terminate the worker even if initialization resolves after the caller aborts.
  const worker = await raceWithAbort(workerPromise, initSignal, () => {
    abortedDuringInit = true;
    void workerPromise.then(
      (created) => created.terminate().catch(() => undefined),
      () => undefined,
    );
  });

  if (abortedDuringInit || initSignal?.aborted) {
    await worker.terminate().catch(() => undefined);
    throw createAbortError(initSignal);
  }

  let closed = false;
  let closePromise: Promise<void> | null = null;
  const close = (): Promise<void> => {
    closed = true;
    closePromise ??= worker
      .terminate()
      .then(() => undefined)
      .catch(() => undefined);
    return closePromise;
  };

  return {
    close,
    async read(page: PDFPageProxy, readSignal?: AbortSignal): Promise<string> {
      const activeSignal = readSignal ?? initSignal;
      assertNotAborted(activeSignal);
      if (closed) {
        throw new Error("Skaner OCR został zamknięty.");
      }

      const base = page.getViewport({ scale: 1 });
      if (
        !Number.isFinite(base.width) ||
        !Number.isFinite(base.height) ||
        base.width <= 0 ||
        base.height <= 0
      ) {
        return "";
      }

      const scale = Math.min(
        MAX_OCR_SCALE,
        TARGET_OCR_MAX_PX / Math.max(base.width, base.height),
      );
      const viewport = page.getViewport({ scale });
      if (
        !Number.isFinite(viewport.width) ||
        !Number.isFinite(viewport.height) ||
        viewport.width <= 0 ||
        viewport.height <= 0
      ) {
        return "";
      }

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));

      try {
        assertNotAborted(activeSignal);
        const renderTask = page.render({ canvas, viewport });
        await raceWithAbort(renderTask.promise, activeSignal, () => {
          try {
            renderTask.cancel();
          } catch {
            // Ignore cancel errors if rendering already settled.
          }
        });
        assertNotAborted(activeSignal);

        const recognizePromise = worker.recognize(canvas);
        const { data } = await raceWithAbort(
          recognizePromise,
          activeSignal,
          () => {
            void close();
          },
        );
        assertNotAborted(activeSignal);

        const confidence = data?.confidence;
        if (
          typeof confidence !== "number" ||
          !Number.isFinite(confidence) ||
          confidence <= MIN_OCR_CONFIDENCE
        ) {
          return "";
        }

        const cleaned = stripControlChars(
          typeof data?.text === "string" ? data.text : "",
        ).trim();

        return cleaned.replace(INVISIBLE_CHARS_RE, "").trim().length > 0
          ? cleaned
          : "";
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
  };
}
