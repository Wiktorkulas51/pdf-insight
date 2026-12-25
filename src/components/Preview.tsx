import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import { loadPdfjs } from "../lib/pdf";
export function Preview({ file, pages }: { file: File; pages: number }) {
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stopped = false;
    let dispose = () => {};
    async function draw() {
      const pdf = await loadPdfjs();
      const data = await file.arrayBuffer();
      if (stopped) return;
      const task = pdf.getDocument({ data });
      dispose = () => {
        void task.destroy();
      };
      const p = await (await task.promise).getPage(page);
      if (stopped || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({
        scale: 1800 / Math.max(base.width, base.height),
      });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      await p.render({ canvas: canvas.current, viewport }).promise;
    }
    draw().catch(() => {
      if (!stopped) setFailed(true);
    });
    return () => {
      stopped = true;
      dispose();
    };
  }, [file, page]);
  function open() {
    const url = URL.createObjectURL(
      new Blob([file], { type: "application/pdf" }),
    );
    window.open(url + "#page=" + page, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return (
    <aside>
      <div className="row">
        <strong>Dokument</strong>
        <div className="actions">
          <button
            aria-label="Poprzednia strona"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </button>
          {page} / {pages}
          <button
            aria-label="Następna strona"
            disabled={page === pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </button>
          <button aria-label="Otwórz PDF w nowej karcie" onClick={open}>
            <Maximize2 />
          </button>
        </div>
      </div>
      {failed ? (
        <p>Otwórz PDF w nowej karcie, aby zobaczyć treść.</p>
      ) : (
        <canvas key={page} ref={canvas} aria-label={"Strona " + page} />
      )}
    </aside>
  );
}
