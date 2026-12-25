import { afterEach, beforeEach, it, expect, vi } from "vitest";
import {
  historyEnabled,
  historyList,
  remember,
  save,
  type Entry,
} from "./history";
const item: Entry = {
  analysis: {
    document: {
      fileName: "abc.pdf",
      pages: 1,
      language: "en",
      type: "inne",
      title: null,
      date: null,
    },
    summary: "Test.",
    amounts: [],
    dates: [],
    entities: { organizations: [], people: [] },
    keyPoints: [],
    keywords: [],
  },
  created: 15,
  emptyPages: [],
  ocrPages: [],
  refs: { amounts: [[1]], dates: [] },
};
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it("persists opt-out without removing existing results", () => {
  expect(save([item])).toBe(true);
  expect(remember(false)).toBe(true);
  expect(historyEnabled()).toBe(false);
  expect(historyList()[0].refs).toBeUndefined();
  expect(historyList()[0].analysis).toEqual(item.analysis);
});
it("keeps readable entries alongside damaged history", () => {
  localStorage.setItem("pdf-insight:v1", JSON.stringify([{}, item]));
  expect(historyList()).toHaveLength(1);
});
it("fails closed without access to storage", () => {
  vi.stubGlobal("localStorage", undefined);
  expect(historyEnabled()).toBe(false);
  expect(save([item])).toBe(false);
  expect(historyList()).toEqual([]);
});
