import type { PDFPageProxy } from "pdfjs-dist";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createWorkerMock = vi.fn();

vi.mock("tesseract.js", () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: (...args: unknown[]) => createWorkerMock(...args),
}));

interface MockCanvas {
  width: number;
  height: number;
}

interface MockWorker {
  recognize: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
}

function makeMockWorker(
  recognizeImpl?: () => Promise<{ data: { confidence: number; text: string } }>,
): MockWorker {
  return {
    recognize: vi.fn(
      recognizeImpl ??
        (async () => ({ data: { confidence: 88, text: "Rozpoznany tekst" } })),
    ),
    terminate: vi.fn(async () => ({ jobId: "t", data: null })),
  };
}

function makeMockPage(options: {
  width: number;
  height: number;
  renderPromise?: Promise<void>;
  cancelSpy?: ReturnType<typeof vi.fn>;
}): {
  page: PDFPageProxy;
  cancel: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
} {
  const cancel = options.cancelSpy ?? vi.fn();
  const render = vi.fn(() => ({
    promise: options.renderPromise ?? Promise.resolve(),
    cancel,
  }));

  const page = {
    getViewport: vi.fn(({ scale = 1 }: { scale?: number } = {}) => ({
      width: options.width * scale,
      height: options.height * scale,
      scale,
    })),
    render,
  } as unknown as PDFPageProxy;

  return { page, cancel, render };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("ocr scanner", () => {
  let createdCanvases: MockCanvas[];

  beforeEach(() => {
    createWorkerMock.mockReset();
    createdCanvases = [];
    vi.stubGlobal("location", { href: "https://example.test/pdf-insight/" });
    vi.stubGlobal("document", {
      createElement: vi.fn((tag: string) => {
        if (tag !== "canvas") {
          throw new Error(`Unexpected tag: ${tag}`);
        }
        const canvas: MockCanvas = { width: 0, height: 0 };
        createdCanvases.push(canvas);
        return canvas;
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes Polish-only or bilingual workers with same-origin OCR paths", async () => {
    const worker = makeMockWorker();
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");

    const plScanner = await scanner(true);
    expect(createWorkerMock).toHaveBeenLastCalledWith(["pol"], 1, {
      workerPath: expect.stringMatching(
        /^https:\/\/example\.test\/(?:.*\/)?ocr\/worker\.min\.js$/,
      ),
      corePath: expect.stringMatching(
        /^https:\/\/example\.test\/(?:.*\/)?ocr\/$/,
      ),
      langPath: expect.stringMatching(
        /^https:\/\/example\.test\/(?:.*\/)?ocr\/$/,
      ),
      workerBlobURL: false,
    });
    await plScanner.close();

    const dualScanner = await scanner(false);
    expect(createWorkerMock).toHaveBeenLastCalledWith(["pol", "eng"], 1, {
      workerPath: expect.stringMatching(/\/ocr\/worker\.min\.js$/),
      corePath: expect.stringMatching(/\/ocr\/$/),
      langPath: expect.stringMatching(/\/ocr\/$/),
      workerBlobURL: false,
    });
    await dualScanner.close();
  });

  it("throws a Polish error when browser DOM globals are unavailable", async () => {
    vi.stubGlobal("document", undefined);
    const { scanner } = await import("./ocr");

    await expect(scanner(true)).rejects.toThrow(/środowiska przeglądarki/i);
    expect(createWorkerMock).not.toHaveBeenCalled();
  });

  it("scales canvases to integer pixel dimensions and clears canvas memory in finally", async () => {
    const worker = makeMockWorker(async () => ({
      data: { confidence: 82, text: "  Aneks\u0000 nr 1\u0007  " },
    }));
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const active = await scanner(true);

    let capturedWidth = 0;
    let capturedHeight = 0;
    const { page, render } = makeMockPage({ width: 10000, height: 1 });
    render.mockImplementation(({ canvas }: { canvas: MockCanvas }) => {
      capturedWidth = canvas.width;
      capturedHeight = canvas.height;
      return { promise: Promise.resolve(), cancel: vi.fn() };
    });

    const text = await active.read(page);
    expect(text).toBe("Aneks nr 1");
    expect(capturedWidth).toBe(1750);
    expect(capturedHeight).toBe(1);
    expect(createdCanvases[0]).toEqual({ width: 0, height: 0 });
    await active.close();
  });

  it("skips rendering and OCR on zero-size or non-finite page viewports", async () => {
    const worker = makeMockWorker();
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const active = await scanner(true);

    for (const dims of [
      { width: 0, height: 792 },
      { width: 612, height: 0 },
      { width: -10, height: 100 },
      { width: Number.NaN, height: 100 },
      { width: Number.POSITIVE_INFINITY, height: 100 },
    ]) {
      const { page, render } = makeMockPage(dims);
      await expect(active.read(page)).resolves.toBe("");
      expect(render).not.toHaveBeenCalled();
    }

    expect(worker.recognize).not.toHaveBeenCalled();
    expect(createdCanvases).toHaveLength(0);
    await active.close();
  });

  it("drops low-confidence, NaN-confidence, and invisible-only OCR results", async () => {
    const worker = makeMockWorker();
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const active = await scanner(true);
    const { page } = makeMockPage({ width: 612, height: 792 });

    worker.recognize.mockResolvedValueOnce({
      data: { confidence: 35, text: "Na granicy" },
    });
    await expect(active.read(page)).resolves.toBe("");

    worker.recognize.mockResolvedValueOnce({
      data: { confidence: Number.NaN, text: "NaN" },
    });
    await expect(active.read(page)).resolves.toBe("");

    worker.recognize.mockResolvedValueOnce({
      data: { confidence: 95, text: "\u0000\u200B\uFEFF   " },
    });
    await expect(active.read(page)).resolves.toBe("");

    worker.recognize.mockResolvedValueOnce({
      data: { confidence: 36, text: "Czytelny tekst" },
    });
    await expect(active.read(page)).resolves.toBe("Czytelny tekst");

    await active.close();
  });

  it("aborts immediately before worker creation when signal is already aborted", async () => {
    const { scanner } = await import("./ocr");
    const controller = new AbortController();
    controller.abort();

    await expect(scanner(true, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(createWorkerMock).not.toHaveBeenCalled();
  });

  it("terminates late-resolving worker when aborted during createWorker", async () => {
    const deferred = createDeferred<MockWorker>();
    createWorkerMock.mockReturnValue(deferred.promise);
    const { scanner } = await import("./ocr");
    const controller = new AbortController();

    const pending = scanner(false, controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const lateWorker = makeMockWorker();
    deferred.resolve(lateWorker);
    await Promise.resolve();
    await Promise.resolve();

    expect(lateWorker.terminate).toHaveBeenCalledTimes(1);
  });

  it("cancels page rendering and cleans canvas when aborted during page.render", async () => {
    const worker = makeMockWorker();
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const controller = new AbortController();
    const active = await scanner(true, controller.signal);

    const renderDeferred = createDeferred<void>();
    const { page, cancel } = makeMockPage({
      width: 612,
      height: 792,
      renderPromise: renderDeferred.promise,
    });

    const pendingRead = active.read(page, controller.signal);
    controller.abort();

    await expect(pendingRead).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(worker.recognize).not.toHaveBeenCalled();
    expect(createdCanvases[0]).toEqual({ width: 0, height: 0 });

    // Rejecting the cancelled render task later must not leak an unhandled rejection.
    renderDeferred.reject(new Error("RenderingCancelledException"));
    await Promise.resolve();
    await active.close();
  });

  it("terminates worker immediately when aborted during worker.recognize", async () => {
    const recognizeDeferred = createDeferred<{
      data: { confidence: number; text: string };
    }>();
    const worker = makeMockWorker(() => recognizeDeferred.promise);
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const controller = new AbortController();
    const active = await scanner(true, controller.signal);
    const { page } = makeMockPage({ width: 612, height: 792 });

    const pendingRead = active.read(page, controller.signal);
    await vi.waitFor(() => {
      expect(worker.recognize).toHaveBeenCalledTimes(1);
    });

    controller.abort();

    await expect(pendingRead).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(createdCanvases[0]).toEqual({ width: 0, height: 0 });

    recognizeDeferred.reject(new Error("Worker terminated"));
    await Promise.resolve();
    await active.close();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("makes close idempotent even if terminate rejects and rejects reads after close", async () => {
    const worker = makeMockWorker();
    worker.terminate.mockRejectedValue(new Error("terminate failed"));
    createWorkerMock.mockResolvedValue(worker);
    const { scanner } = await import("./ocr");
    const active = await scanner(true);

    await expect(active.close()).resolves.toBeUndefined();
    await expect(active.close()).resolves.toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledTimes(1);

    const { page } = makeMockPage({ width: 612, height: 792 });
    await expect(active.read(page)).rejects.toThrow(/zamknięty/i);
  });
});
