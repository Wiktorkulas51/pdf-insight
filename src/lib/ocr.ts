import { createWorker, OEM } from "tesseract.js";
import type { PDFPageProxy } from "pdfjs-dist";
export async function scanner(polish: boolean) {
  const root = new URL(import.meta.env.BASE_URL + "ocr/", location.href).href;
  const worker = await createWorker(
    polish ? ["pol"] : ["pol", "eng"],
    OEM.LSTM_ONLY,
    {
      workerPath: root + "worker.min.js",
      corePath: root,
      langPath: root,
      workerBlobURL: false,
    },
  );
  return {
    close: () => worker.terminate(),
    async read(page: PDFPageProxy) {
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(3, 1750 / Math.max(base.width, base.height)),
      });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      return data.confidence > 35 ? data.text.trim() : "";
    },
  };
}
