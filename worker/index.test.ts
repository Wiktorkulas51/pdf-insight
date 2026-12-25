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
