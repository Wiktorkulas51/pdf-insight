import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfjs } from "../lib/pdf";

export function Preview({
  file,
  pages,
  page,
  setPage,
}: {
  file: File;
  pages: number;
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
}) {
  const [revision, resize] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let width = el.clientWidth;
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      if (el.hidden || el.clientWidth === width) return;
      width = el.clientWidth;
      clearTimeout(timer);
      timer = window.setTimeout(() => resize((n) => n + 1), 140);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failedPage, setFailed] = useState<number>();
  const failed = failedPage === 0 || failedPage === page;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stopped = false;
    let dispose = () => {};
    async function openFile() {
      const [lib, data] = await Promise.all([loadPdfjs(), file.arrayBuffer()]);
      if (stopped) return;
      const task = lib.getDocument({ data });
      dispose = () => {
        void task.destroy().catch(() => undefined);
      };
      const doc = await task.promise;
      if (!stopped) setPdf(doc);
    }
    openFile().catch(() => {
      if (!stopped) setFailed(0);
    });
    return () => {
      stopped = true;
      dispose();
    };
  }, [file]);
  useEffect(() => {
    if (!pdf) return;
    let stopped = false;
    let cancel = () => {};
    async function draw(doc: PDFDocumentProxy) {
      const p = await doc.getPage(page);
      const el = canvas.current;
      if (stopped || !el) return;
      const base = p.getViewport({ scale: 1 });
      const scale = Math.min(
        1800 / Math.max(base.width, base.height),
        (el.clientWidth * Math.max(2, devicePixelRatio)) / base.width,
      );
      const viewport = p.getViewport({ scale });
      el.width = viewport.width;
      el.height = viewport.height;
      const render = p.render({ canvas: el, viewport });
      cancel = () => render.cancel();
      try {
        await render.promise;
        if (!stopped) setFailed(undefined);
      } finally {
        p.cleanup();
      }
    }
    draw(pdf).catch(() => {
      if (!stopped) setFailed(page);
    });
    return () => {
      stopped = true;
      cancel();
    };
  }, [page, pdf, revision]);
  function open() {
    const url = URL.createObjectURL(
      new Blob([file], { type: "application/pdf" }),
    );
    window.open(url + "#page=" + page, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return (
    <aside tabIndex={-1} aria-label="Podgląd dokumentu">
      <div className="row">
        <strong>Dokument</strong>
        <div className="actions">
          <button
            aria-label="Poprzednia strona"
            aria-disabled={page === 1}
            onClick={() => setPage((n) => Math.max(1, n - 1))}
          >
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            {page} / {pages}
          </span>
          <button
            aria-label="Następna strona"
            aria-disabled={page === pages}
            onClick={() => setPage((n) => Math.min(pages, n + 1))}
          >
            <ChevronRight />
          </button>
          <button aria-label="Otwórz PDF w nowej karcie" onClick={open}>
            <Maximize2 />
          </button>
        </div>
      </div>
      {failed && <p>Otwórz PDF w nowej karcie, aby zobaczyć treść.</p>}
      <canvas hidden={failed} ref={canvas} aria-label={"Strona " + page} />
    </aside>
  );
}
