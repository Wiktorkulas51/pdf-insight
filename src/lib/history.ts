import { z } from "zod";
import { analysisSchema } from "./schema";
const entry = z.object({
  analysis: analysisSchema,
  created: z.number(),
  emptyPages: z.array(z.number()),
  ocrPages: z.array(z.number()),
});
export type Entry = z.infer<typeof entry>;
const key = "pdf-insight:v1";
export function historyList(): Entry[] {
  try {
    return z
      .array(entry)
      .parse(JSON.parse(localStorage.getItem(key) ?? "[]"))
      .slice(0, 5);
  } catch {
    return [];
  }
}
export function save(items: Entry[]) {
  try {
    if (items.length) localStorage.setItem(key, JSON.stringify(items));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
