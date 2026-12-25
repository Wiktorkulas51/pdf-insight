import { it, expect, vi } from "vitest";
import { validated, InvalidOutput, splitText } from "./analyze";
it("preserves all text through chunk boundaries", () => {
  const text = ("abc ".repeat(24) + "\n").repeat(5);
  const parts = splitText(text, 100);
  expect(parts.join("")).toBe(text);
  expect(parts.every((p) => p.length <= 100)).toBe(true);
});
it("stops after two invalid responses", async () => {
  const run = vi.fn(async () => "{}");
  await expect(validated(run)).rejects.toThrow(InvalidOutput);
  expect(run).toHaveBeenCalledTimes(2);
});
it("recovers once from malformed output", async () => {
  const run = vi
    .fn()
    .mockResolvedValueOnce("bad")
    .mockResolvedValueOnce(
      JSON.stringify({
        document: { language: "en", type: "inne", title: null, date: null },
        summary: "One. Two. Three.",
        keyPoints: [],
        entities: { organizations: [], people: [] },
        amounts: [],
        dates: [],
        keywords: [],
      }),
    );
  expect((await validated(run)).document.language).toBe("en");
  expect(run).toHaveBeenLastCalledWith(true);
});
