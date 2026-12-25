import { it, expect } from "vitest";
import { references } from "./references";
import type { Analysis } from "./schema";
const a: Analysis = {
  document: {
    language: "pl",
    fileName: "x.pdf",
    pages: 2,
    type: "inne",
    title: null,
    date: null,
  },
  summary: "Opis.",
  keyPoints: [],
  keywords: [],
  entities: { organizations: [], people: [] },
  amounts: [500, 12500, 12.5].map((value) => ({
    value,
    currency: "PLN",
    context: "Cena",
  })),
  dates: [{ date: "2027-04-01", context: "Termin" }],
};
it("links only matching amounts and dates, including OCR line breaks", () => {
  expect(
    references(
      "--- Strona 1 ---\n12\n500,00 zł, 500 EUR. 1 kwietnia 2027\n--- Strona 2 ---\n12,50 PLN 01.04.2027",
      a,
    ),
  ).toEqual({ amounts: [[], [1], [2]], dates: [[1, 2]] });
});
it("omits links if text contains extra page markers", () => {
  expect(
    references(
      "--- Strona 1 ---\n--- Strona 2 ---\n--- Strona 3 ---\n500 PLN",
      a,
    ).amounts,
  ).toEqual([]);
});
