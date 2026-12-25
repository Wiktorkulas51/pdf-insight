import { Folder, Paper } from "./components/Paper";
import { useRef, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  History,
  Upload,
  LockKeyhole,
  ArrowRight,
  FileText,
  X,
  Trash2,
  CircleAlert,
  ScanText,
  Plus,
  ArrowUpRight,
} from "lucide-react";
import { analyze } from "./api/analyze";
import {
  historyList,
  historyEnabled,
  remember,
  save,
  type Entry,
} from "./lib/history";
import { Result } from "./components/Result";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";

function App() {
  const [items, setItems] = useState(historyList);
  const [storageError, setStorageError] = useState(false);
  const [keep, setKeep] = useState(historyEnabled);
  function toggleKeep(value: boolean) {
    setKeep(value);
    setStorageError(!remember(value));
  }
  const [drag, setDrag] = useState(false);
  const [loading, setLoading] = useState("");
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [entry, setEntry] = useState<Entry>();
  const [file, setFile] = useState<File>();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const update = (next: Entry[]) => {
    setItems(next);
    setStorageError(!save(next));
  };
  function reset() {
    active.current?.abort();
    setStorageError(false);
    setDrag(false);
    setLoading("");
    setRetry(false);
    setError("");
    setEntry(undefined);
    setFile(undefined);
    window.scrollTo(0, 0);
  }
  async function start(selected?: File) {
    reset();
    const control = new AbortController();
    active.current = control;
    const { signal } = control;
    setLoading("Przygotowuję dokument");
    try {
      if (!selected) {
        setRetry(true);
        const response = await fetch(import.meta.env.BASE_URL + "oferta.pdf", {
          signal,
        });
        if (!response.ok) throw new Error("Nie udało się pobrać przykładu.");
        selected = new File(
          [await response.blob()],
          "Oferta Forma Studio.pdf",
          { type: "application/pdf" },
        );
      }
      signal.throwIfAborted();
      setRetry(false);
      setFile(selected);
      const result = await analyze(
        selected,
        (label, ready) => {
          if (!signal.aborted) {
            setLoading(label);
            if (ready) setRetry(true);
          }
        },
        signal,
      );
      if (signal.aborted) return;
      setEntry(result);
      if (keep && historyEnabled())
        update([result, ...historyList()].slice(0, 5));
    } catch (e) {
      if (!signal.aborted)
        setError(
          e instanceof TypeError
            ? "Sprawdź połączenie z internetem i spróbuj ponownie."
            : e instanceof Error && e.name === "TimeoutError"
              ? "Analiza trwa zbyt długo. Spróbuj ponownie."
              : e instanceof Error
                ? e.message
                : "Nie udało się odczytać dokumentu.",
        );
    } finally {
      if (!signal.aborted) setLoading("");
    }
  }
  useEffect(() => {
    function preventNavigation(e: DragEvent) {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    }
    window.addEventListener("dragover", preventNavigation);
    window.addEventListener("drop", preventNavigation);
    function refresh(e: StorageEvent) {
      if (e.storageArea === localStorage) {
        setItems(historyList());
        setKeep(historyEnabled());
      }
    }
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("dragover", preventNavigation);
      window.removeEventListener("drop", preventNavigation);
    };
  }, []);
  useEffect(() => {
    if (entry || error || document.activeElement === document.body)
      document
        .querySelector<HTMLElement>(error || loading ? ".busy h2" : "main h1")
        ?.focus({ preventScroll: true });
  }, [entry, error, loading]);
  const choose = () => input.current?.click();
  return (
    <>
      <header>
        <nav>
          <button className="brand" onClick={reset}>
            <img src={import.meta.env.BASE_URL + "mark.svg"} alt="" />
            PDF Insight
          </button>
          <div className="actions">
            {entry && (
              <button onClick={reset}>
                <Plus />
                Nowa analiza
              </button>
            )}
            <button
              disabled={!!loading}
              onClick={() => dialog.current?.showModal()}
            >
              <History />
              Historia{items.length > 0 && <small>{items.length}</small>}
            </button>
          </div>
        </nav>
      </header>
      <input
        hidden
        ref={input}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void start(f);
        }}
      />
      {entry ? (
        <Result key={entry.created} entry={entry} file={file} />
      ) : (
        <>
          <Paper drag={drag} paused={!!loading} />
          <main className="home">
            <h1 tabIndex={-1}>Przeanalizuj PDF</h1>
            <p className="lead">
              Podsumowanie, kluczowe dane i eksport do JSON.
            </p>
            <div className="workbench">
              {loading || error ? (
                <section className="drop busy" role="status">
                  {error ? (
                    <CircleAlert className="bad" />
                  ) : (
                    <div className="scan">
                      <ScanText />
                    </div>
                  )}
                  <h2 tabIndex={-1}>
                    {error ? "Analiza nie powiodła się" : loading}
                  </h2>
                  <p>{error || file?.name}</p>
                  <div className="actions">
                    {error && retry && (
                      <button className="primary" onClick={() => start(file)}>
                        Spróbuj ponownie
                      </button>
                    )}
                    <button
                      className={error && !retry ? "primary" : ""}
                      onClick={error ? choose : reset}
                    >
                      {error ? "Zmień plik" : "Anuluj"}
                    </button>
                  </div>
                  {error && <button onClick={reset}>Wróć</button>}
                </section>
              ) : (
                <>
                  <section
                    onPointerMove={(e) => {
                      if (
                        e.pointerType !== "mouse" ||
                        matchMedia("(prefers-reduced-motion: reduce)").matches
                      )
                        return;
                      const box = e.currentTarget.getBoundingClientRect();
                      const el =
                        e.currentTarget.querySelector<HTMLElement>(".folder");
                      el?.style.setProperty(
                        "--tilt",
                        ((e.clientX - box.left) / box.width - 0.5) * 16 + "deg",
                      );
                    }}
                    className={"drop " + (drag ? "drag" : "")}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDrag(true);
                    }}
                    onDragLeave={(e) => {
                      if (!(
                        e.relatedTarget instanceof Node &&
                        e.currentTarget.contains(e.relatedTarget)
                      ))
                        setDrag(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDrag(false);
                      const files = e.dataTransfer.files;
                      if (files.length === 1) void start(files[0]);
                      else {
                        setFile(undefined);
                        setError("Wybierz jeden dokument PDF.");
                      }
                    }}
                    onClick={choose}
                  >
                    <Folder />
                    <h2>
                      {drag ? "Upuść dokument tutaj" : "Przeciągnij PDF tutaj"}
                    </h2>
                    <p>Jeden plik PDF do 10 MB</p>
                    <button
                      className="primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        choose();
                      }}
                    >
                      <Upload />
                      Wybierz plik
                    </button>
                  </section>
                  <button className="sample" onClick={() => start()}>
                    <span className="fileIcon">
                      <FileText />
                    </span>
                    <span>
                      <strong>Wypróbuj na przykładzie</strong>
                      <sub>Oferta Forma Studio · 1 strona</sub>
                    </span>
                    <ArrowRight />
                  </button>
                </>
              )}
            </div>
            <div className="privacy">
              <LockKeyhole />
              Tekst trafia do Cloudflare Workers AI. PDF zostaje na urządzeniu.
            </div>
          </main>
        </>
      )}
      {storageError && (
        <p role="status">
          Nie udało się zapisać zmian w historii przeglądarki.
        </p>
      )}
      <footer>
        <button
          className="save"
          aria-label="Zapisywanie analiz"
          aria-pressed={keep}
          disabled={!!loading}
          onClick={() => toggleKeep(!keep)}
        >
          <i />
          Historia {keep ? "włączona" : "wyłączona"}
        </button>
        <a
          href="https://github.com/Wiktorkulas51/pdf-insight"
          target="_blank"
          rel="noreferrer"
        >
          Kod na GitHubie <ArrowUpRight />
        </a>
      </footer>
      <dialog
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            e.currentTarget.close();
        }}
        ref={dialog}
        aria-labelledby="history"
      >
        <div className="row">
          <h2 id="history">Historia analiz</h2>
          <button aria-label="Zamknij" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <p>
          Ostatnie 5 wyników zapisujemy tylko w tej przeglądarce, bez plików
          PDF.
        </p>
        <label className="remember">
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => toggleKeep(e.target.checked)}
          />
          Zapisuj nowe wyniki w tej przeglądarce
        </label>
        {!items.length && <p>Nie masz jeszcze żadnych analiz.</p>}
        {items.map((item) => (
          <div className="row history" key={item.created}>
            <button
              onClick={() => {
                reset();
                setEntry(item);
                dialog.current?.close();
              }}
            >
              <FileText />
              <span>
                {item.analysis.document.fileName}
                <sub>{new Date(item.created).toLocaleString("pl")}</sub>
              </span>
            </button>
            <button
              aria-label={"Usuń " + item.analysis.document.fileName}
              onClick={() => update(items.filter((x) => x !== item))}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
