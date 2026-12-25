import { z } from "zod";
import { analysisSchema } from "./schema";
const entry = z.object({
  analysis: analysisSchema,
  created: z.number(),
  emptyPages: z.array(z.number()),
  ocrPages: z.array(z.number()),
});
export type Entry = z.infer<typeof entry> & {
  refs?: import("./references").References;
};
const key = "pdf-insight:v1";
export function historyList(): Entry[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.slice(0, 5).flatMap((item) => {
      const result = entry.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}
export function save(items: Entry[]) {
  try {
    if (items.length)
      localStorage.setItem(
        key,
        JSON.stringify(items.map((item) => entry.parse(item))),
      );
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

const preference = key + ":enabled";
export function historyEnabled() {
  try {
    return localStorage.getItem(preference) !== "off";
  } catch {
    return false;
  }
}
export function remember(enabled: boolean) {
  try {
    localStorage.setItem(preference, enabled ? "on" : "off");
    return true;
  } catch {
    return false;
  }
}
