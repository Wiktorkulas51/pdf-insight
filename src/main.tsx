import { useRef, useState } from "react";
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
  LoaderCircle,
  Plus,
  ArrowUpRight,
} from "lucide-react";
import { analyze } from "./api/analyze";
import { historyList, save, type Entry } from "./lib/history";
import { Result } from "./components/Result";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";

function App() {
  const [items, setItems] = useState(historyList);
  const [storageError, setStorageError] = useState(false);
  const [drag, setDrag] = useState(false);
  const [loading, setLoading] = useState("");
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
    setLoading("");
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
      setFile(selected);
      const result = await analyze(
        selected,
        (label) => {
          if (!signal.aborted) setLoading(label);
        },
        signal,
      );
      if (signal.aborted) return;
      setEntry(result);
      update([result, ...items].slice(0, 5));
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
        <main className="home">
          <h1>Analiza dokumentu PDF</h1>
          <p className="lead">
            Wgraj plik, aby uzyskać podsumowanie, najważniejsze informacje i
            dane JSON.
          </p>
          {loading || error ? (
            <section className="drop busy" aria-live="polite">
              {error ? (
                <CircleAlert className="bad" />
              ) : (
                <LoaderCircle className="spin" />
              )}
              <h2>{error ? "Analiza nie powiodła się" : loading}</h2>
              <p>{error || file?.name}</p>
              <div className="actions">
                {error && (
                  <button
                    className="primary"
                    onClick={() => (file ? start(file) : choose())}
                  >
                    Spróbuj ponownie
                  </button>
                )}
                <button onClick={error ? choose : reset}>
                  {error ? "Zmień plik" : "Anuluj"}
                </button>
              </div>
              {error && <button onClick={reset}>Wróć</button>}
            </section>
          ) : (
            <>
              <section
                className={"drop " + (drag ? "drag" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null))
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
                <div className="papers" aria-hidden="true">
                  <div className="sheet back" />
                  <div className="sheet front">
                    <b>PDF</b>
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="glass" />
                </div>
                <h2>
                  {drag ? "Upuść dokument tutaj" : "Przeciągnij i upuść PDF"}
                </h2>
                <p>Jeden plik do 10 MB</p>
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
              <div className="privacy">
                <LockKeyhole />
                Tekst analizuje Cloudflare Workers AI. Wyniki zapisują się w tej
                przeglądarce.
              </div>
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
        </main>
      )}
      {storageError && (
        <p role="status">
          Nie udało się zapisać zmian w historii przeglądarki.
        </p>
      )}
      <footer>
        <span>PDF Insight</span>
        <a
          href="https://github.com/Wiktorkulas51/pdf-insight"
          target="_blank"
          rel="noreferrer"
        >
          Kod na GitHubie <ArrowUpRight />
        </a>
      </footer>
      <dialog ref={dialog} aria-labelledby="history">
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
