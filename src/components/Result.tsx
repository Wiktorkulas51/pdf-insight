import { useState, useRef, useEffect } from "react";
import { Download, Copy, FileText, Check } from "lucide-react";
import type { Entry } from "../lib/history";
import { Preview } from "./Preview";
const tabs = ["Podsumowanie", "Dane", "JSON"];
export function Result({ entry, file }: { entry: Entry; file?: File }) {
  const [page, setPage] = useState(1);
  function links(pages: number[] = []) {
    if (!file || !pages.length) return null;
    return (
      <span className="matches">
        {pages.slice(0, 4).map((n) => (
          <button
            key={n}
            aria-label={"Pokaż stronę " + n}
            onClick={() => {
              setPage(n);
              const aside = document.querySelector("aside");
              aside?.focus({ preventScroll: true });
              aside?.scrollIntoView({ block: "nearest" });
            }}
          >
            str. {n}
          </button>
        ))}
      </span>
    );
  }
  const [tab, setTab] = useState(0);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [copied, setCopied] = useState("");
  const { analysis: a, ocrPages, emptyPages } = entry;
  const d = a.document;
  const json = JSON.stringify(a, null, 2);
  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    link.download = d.fileName.replace(/\.pdf$/i, "") + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(json);
      setCopied("Skopiowano");
    } catch {
      setCopied("Zaznacz i skopiuj ręcznie");
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(""), 2500);
  }
  return (
    <main className="result">
      <div className="row heading">
        <div>
          <h1 tabIndex={-1}>{d.title || d.fileName}</h1>
          <p>
            <FileText />
            {d.fileName} · {d.pages} str. · {d.language.toUpperCase()}
          </p>
        </div>
        <button className="primary" onClick={download}>
          <Download />
          Pobierz JSON
        </button>
      </div>
      {emptyPages.length > 0 && (
        <p className="warning">
          Pominięte strony bez czytelnego tekstu: {emptyPages.join(", ")}.
        </p>
      )}
      <div className={file ? "split" : ""}>
        <article>
          <div
            className="tabs"
            role="tablist"
            aria-label="Wynik analizy"
            data-active={tab}
          >
            {tabs.map((name, i) => (
              <button
                key={name}
                role="tab"
                id={"tab-" + i}
                aria-controls="panel"
                aria-selected={tab === i}
                tabIndex={tab === i ? 0 : -1}
                onKeyDown={(e) => {
                  const target = {
                    ArrowRight: (i + 1) % tabs.length,
                    ArrowLeft: (i + tabs.length - 1) % tabs.length,
                    Home: 0,
                    End: tabs.length - 1,
                  }[e.key];
                  if (target === undefined) return;
                  e.preventDefault();
                  setTab(target);
                  document.getElementById("tab-" + target)?.focus();
                }}
                onClick={() => setTab(i)}
              >
                {name}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="panel"
            aria-labelledby={"tab-" + tab}
            tabIndex={0}
          >
            {tab === 0 ? (
              <>
                <div className="meta">
                  <span>{d.type}</span>
                  {d.date && <time>{d.date}</time>}
                </div>
                <p className="summary">{a.summary}</p>
                {!!a.keyPoints.length && (
                  <>
                    <h2>Kluczowe informacje</h2>
                    <ul>
                      {a.keyPoints.map((point, i) => (
                        <li key={i}>{point}</li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="chips">
                  {a.keywords.map((word, i) => (
                    <span key={i}>{word}</span>
                  ))}
                </div>
              </>
            ) : tab === 1 ? (
              <div className="data">
                <h2>Kwoty</h2>
                {a.amounts.map((v, i) => (
                  <div className="datum" key={i}>
                    <span>
                      {v.context}
                      {links(entry.refs?.amounts[i])}
                    </span>
                    <strong>
                      {v.value.toLocaleString("pl", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 6,
                      })}{" "}
                      {v.currency}
                    </strong>
                  </div>
                ))}
                {!a.amounts.length && "Brak kwot"}
                <h2>Daty</h2>
                {a.dates.map((v, i) => (
                  <div className="datum" key={i}>
                    <span>
                      {v.context}
                      {links(entry.refs?.dates[i])}
                    </span>
                    <strong>{v.date}</strong>
                  </div>
                ))}
                {!a.dates.length && "Brak dat"}
                <h2>Organizacje</h2>
                {a.entities.organizations.join(", ") || "Brak organizacji"}
                <h2>Osoby</h2>
                {a.entities.people.join(", ") || "Brak osób"}
              </div>
            ) : (
              <>
                <div className="row">
                  <strong>JSON</strong>
                  <button onClick={copy}>
                    {copied === "Skopiowano" ? <Check /> : <Copy />}
                    {copied || "Kopiuj JSON"}
                  </button>
                </div>
                <pre tabIndex={0}>{json}</pre>
              </>
            )}
          </div>
          <p className="note">
            {ocrPages.length > 0
              ? "OCR na stronach: " + ocrPages.join(", ") + ". "
              : ""}
            Sprawdź dane z oryginałem. AI może popełnić błąd.
          </p>
        </article>
        {file && (
          <Preview page={page} setPage={setPage} file={file} pages={d.pages} />
        )}
      </div>
    </main>
  );
}
