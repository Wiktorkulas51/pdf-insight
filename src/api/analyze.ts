import { analysisSchema } from "../lib/schema";
import { readPdf } from "../lib/pdf";
export async function analyze(
  file: File,
  status: (label: string) => void,
  signal: AbortSignal,
) {
  const { pages, text, emptyPages, ocrPages } = await readPdf(
    file,
    (n, total) => status("Odczyt strony " + n + " z " + total),
    signal,
    (n) => status("Rozpoznawanie tekstu na stronie " + n),
  );
  status("Analizuję treść dokumentu");
  const url = import.meta.env.VITE_API_URL;
  if (!url) throw new Error("Brak konfiguracji API.");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, size: file.size, pages, text }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(
      typeof body?.error === "string"
        ? body.error
        : "Nie udało się połączyć z usługą AI.",
    );
  const result = analysisSchema.safeParse(body);
  if (!result.success)
    throw new Error("Odpowiedź nie spełnia wymagań formatu JSON.");
  return { analysis: result.data, emptyPages, ocrPages, created: Date.now() };
}
