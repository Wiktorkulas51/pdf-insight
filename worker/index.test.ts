import { it, expect, vi } from "vitest";
import type { Ai } from "@cloudflare/workers-types";
import api from "./index";
const origin = "https://example.org";
const body = { fileName: "x.pdf", pages: 1, size: 123, text: "Short document" };
function request(data = body, allowed = true, caller = origin) {
  const json = JSON.stringify(data);
  const run = vi.fn();
  const req = new Request("https://api.example.org/analyze", {
    method: "POST",
    headers: {
      Origin: caller,
      "Content-Length": String(json.length),
      "Content-Type": "application/json",
    },
    body: json,
  });
  return {
    run,
    response: api.fetch(req, {
      AI: { run } as unknown as Ai,
      ORIGIN: origin,
      LIMIT: { limit: async () => ({ success: allowed }) },
    }),
  };
}
it("denies a foreign origin before inference", async () => {
  const { run, response } = request(
    body,
    true,
    "https://different.example.org",
  );
  const res = await response;
  expect(res.status).toBe(403);
  expect(res.headers.has("access-control-allow-origin")).toBe(false);
  expect(run).not.toHaveBeenCalled();
});
it("enforces quota before inference", async () => {
  const { run, response } = request(body, false);
  expect((await response).status).toBe(429);
  expect(run).not.toHaveBeenCalled();
});
it.each([
  { size: 10000001 },
  { pages: 201 },
  { text: "a".repeat(180001) },
  { fileName: "file.exe" },
  { text: "  " },
])("rejects invalid metadata or text, case %#", async (patch) => {
  const { run, response } = request({ ...body, ...patch });
  expect((await response).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});

it.each(["", "1"])(
  "measures the actual body with Content-Length %j",
  async (length) => {
    const run = vi.fn();
    const headers = new Headers({
      Origin: origin,
      "Content-Type": "application/json",
    });
    if (length) headers.set("Content-Length", length);
    const req = new Request("https://api.example.org/analyze", {
      method: "POST",
      headers,
      body: length
        ? JSON.stringify({ ...body, text: "ą".repeat(410000) })
        : "{}",
    });
    const res = await api.fetch(req, {
      AI: { run } as unknown as Ai,
      ORIGIN: origin,
      LIMIT: { limit: async () => ({ success: true }) },
    });
    expect(res.status).toBe(length ? 413 : 400);
    expect(run).not.toHaveBeenCalled();
  },
);

it("returns JSON and CORS when the rate limiter fails", async () => {
  const run = vi.fn();
  const req = new Request("https://api.example.org/analyze", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "Content-Length": "2",
    },
    body: "{}",
  });
  const res = await api.fetch(req, {
    AI: { run } as unknown as Ai,
    ORIGIN: origin,
    LIMIT: { limit: vi.fn().mockRejectedValue(new Error("unavailable")) },
  });
  expect(res.status).toBe(503);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(await res.json()).toEqual({ error: expect.any(String) });
  expect(run).not.toHaveBeenCalled();
});

it.each([200, 502, 503])(
  "returns HTTP %i with the existing JSON contract",
  async (status) => {
    const content = {
      document: { language: "pl", type: "inne", title: null, date: null },
      summary: "Brak szczegółów.",
      keyPoints: [],
      entities: { organizations: [], people: [] },
      amounts: [],
      dates: [],
      keywords: [],
    };
    const run = vi.fn();
    if (status === 503)
      run.mockRejectedValue(new Error("provider unavailable"));
    else
      run.mockResolvedValue(
        status === 502
          ? {}
          : {
              choices: [{ message: { content: JSON.stringify(content) } }],
            },
      );
    const req = new Request("https://api.example.org/analyze", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, text: "Krótki dokument." }),
    });
    const res = await api.fetch(req, {
      AI: { run } as unknown as Ai,
      ORIGIN: origin,
      LIMIT: { limit: async () => ({ success: true }) },
    });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(
      status === 200
        ? {
            ...content,
            document: {
              ...content.document,
              fileName: body.fileName,
              pages: body.pages,
            },
          }
        : { error: expect.any(String) },
    );
    expect(run).toHaveBeenCalledTimes(status === 502 ? 2 : 1);
  },
);
