import type { Ai, RateLimit } from "@cloudflare/workers-types";
import { z } from "zod";
import { analysisSchema } from "../src/lib/schema";
import { analyze, InvalidOutput } from "./analyze";

interface Env {
  AI: Ai;
  LIMIT: RateLimit;
  ORIGIN: string;
}
const MAX_BODY_BYTES = 800000;

async function readJson(req: Request): Promise<unknown> {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return undefined;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
const input = z.strictObject({
  fileName: z
    .string()
    .trim()
    .max(512)
    .regex(/\.pdf$/i),
  size: z.number().int().positive().max(10000000),
  pages: z.number().int().min(1).max(200),
  text: z.string().trim().min(1).max(180000),
});
export default {
  async fetch(req: Request, env: Env) {
    if (req.headers.get("Origin") !== env.ORIGIN)
      return new Response(null, { status: 403 });
    const headers = {
      "Access-Control-Allow-Origin": env.ORIGIN,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
    };
    const fail = (status: number, error: string) =>
      Response.json({ error }, { headers, status });
    if (new URL(req.url).pathname !== "/analyze")
      return fail(404, "Nie znaleziono usługi.");
    if (req.method === "OPTIONS")
      return new Response(null, { headers, status: 204 });
    if (req.method !== "POST") return fail(405, "Niedozwolona metoda.");
    const length = req.headers.get("Content-Length");
    if (
      length !== null &&
      (!/^\d+$/.test(length) ||
        Number(length) === 0 ||
        Number(length) > MAX_BODY_BYTES)
    )
      return fail(413, "Nieprawidłowy rozmiar danych.");
    if (
      req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
      "application/json"
    )
      return fail(415, "Nieprawidłowy format danych.");
    let quota;
    try {
      quota = await env.LIMIT.limit({
        key: req.headers.get("CF-Connecting-IP") ?? "local",
      });
    } catch {
      return fail(503, "Sprawdzenie limitu analiz jest chwilowo niedostępne.");
    }
    if (!quota.success)
      return fail(429, "Limit analiz został osiągnięty. Spróbuj za minutę.");
    const json = await readJson(req);
    if (json === undefined) return fail(413, "Nieprawidłowy rozmiar danych.");
    const body = input.safeParse(json);
    if (!body.success) return fail(400, "Sprawdź rozmiar i treść dokumentu.");
    const { fileName, pages, text } = body.data;
    try {
      const value = await analyze(env.AI, text);
      return Response.json(
        analysisSchema.parse({
          ...value,
          document: { ...value.document, fileName, pages },
        }),
        { headers },
      );
    } catch (error) {
      if (error instanceof InvalidOutput)
        return fail(
          502,
          "AI dwukrotnie zwróciła nieprawidłowe dane. Ponów analizę.",
        );
      return fail(
        503,
        "Usługa AI jest chwilowo niedostępna. Spróbuj ponownie później.",
      );
    }
  },
};
