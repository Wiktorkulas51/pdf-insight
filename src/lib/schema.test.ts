import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  analysisSchema,
  contentSchema,
  documentTypeSchema,
  type Analysis,
  type AnalysisContent,
} from "./schema";

function createValidContent(): AnalysisContent {
  return {
    document: {
      language: "pl",
      type: "umowa",
      title: "Umowa serwisowa",
      date: "2026-09-01",
    },
    summary:
      "Umowa dotyczy świadczenia usług serwisowych przez Przykład sp. z o.o. Okres obowiązywania wynosi 12 mies. i obejmuje SLA. Wynagrodzenie wynosi 12.500,00 PLN miesięcznie.",
    keyPoints: [
      "Okres umowy wynosi 12 miesięcy.",
      "Wynagrodzenie miesięczne to 12 500,00 PLN.",
      "Umowa obejmuje gwarantowany poziom SLA.",
    ],
    entities: {
      organizations: ["Przykład sp. z o.o."],
      people: [],
    },
    amounts: [{ value: 12500.0, currency: "PLN", context: "wynagrodzenie" }],
    dates: [{ date: "2026-10-01", context: "termin płatności" }],
    keywords: ["serwis", "SLA"],
  };
}

function createValidAnalysis(): Analysis {
  const content = createValidContent();
  return {
    ...content,
    document: {
      ...content.document,
      fileName: "umowa.pdf",
      pages: 4,
    },
  };
}

describe("analysisSchema and contentSchema", () => {
  it("accepts a complete valid analysis payload", () => {
    const input = createValidAnalysis();
    const parsed = analysisSchema.parse(input);
    expect(parsed).toEqual(input);
  });

  it("accepts AI content without fileName and pages and strips them if provided", () => {
    const content = createValidContent();
    expect(contentSchema.parse(content)).toEqual(content);

    const parsedWithMeta = contentSchema.parse(createValidAnalysis());
    expect("fileName" in parsedWithMeta.document).toBe(false);
    expect("pages" in parsedWithMeta.document).toBe(false);
  });

  it("requires valid document.fileName and document.pages in analysisSchema", () => {
    const base = createValidAnalysis();

    expect(
      analysisSchema.safeParse({
        ...base,
        document: { ...base.document, fileName: "   " },
      }).success,
    ).toBe(false);

    const withoutFileName = { ...base.document } as Record<string, unknown>;
    delete withoutFileName.fileName;
    expect(
      analysisSchema.safeParse({ ...base, document: withoutFileName }).success,
    ).toBe(false);

    const withoutPages = { ...base.document } as Record<string, unknown>;
    delete withoutPages.pages;
    expect(
      analysisSchema.safeParse({ ...base, document: withoutPages }).success,
    ).toBe(false);

    for (const invalidPages of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, pages: invalidPages },
        }).success,
      ).toBe(false);
    }
  });

  it("accepts minimal empty-data payload with null title/date and empty arrays", () => {
    const minimal: Analysis = {
      document: {
        fileName: "skan.pdf",
        pages: 1,
        language: "pl",
        type: "inne",
        title: null,
        date: null,
      },
      summary:
        "Dokument nie zawiera wystarczających danych do szczegółowej analizy.",
      keyPoints: [],
      entities: {
        organizations: [],
        people: [],
      },
      amounts: [],
      dates: [],
      keywords: [],
    };

    expect(analysisSchema.parse(minimal)).toEqual(minimal);
  });

  it("validates all allowed document types and rejects unknown types", () => {
    for (const type of ["faktura", "umowa", "oferta", "raport", "inne"]) {
      expect(documentTypeSchema.safeParse(type).success).toBe(true);
    }

    expect(documentTypeSchema.safeParse("paragon").success).toBe(false);
    expect(documentTypeSchema.safeParse("").success).toBe(false);
  });

  it("validates nullable title and rejects blank or missing title", () => {
    const base = createValidAnalysis();

    expect(
      analysisSchema.parse({
        ...base,
        document: { ...base.document, title: "  Umowa ramowa  " },
      }).document.title,
    ).toBe("Umowa ramowa");

    expect(
      analysisSchema.parse({
        ...base,
        document: { ...base.document, title: null },
      }).document.title,
    ).toBeNull();

    for (const invalidTitle of ["", "   ", undefined]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, title: invalidTitle },
        }).success,
      ).toBe(false);
    }
  });

  it("validates ISO 8601 calendar dates on document.date and dates[]", () => {
    const base = createValidAnalysis();

    for (const validDate of ["2026-09-01", "2024-02-29"]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, date: validDate },
          dates: [{ date: validDate, context: "data" }],
        }).success,
      ).toBe(true);
    }

    for (const invalidDate of [
      "2026-02-29",
      "2026-13-01",
      "2026-09-31",
      "2026-9-1",
      "01-09-2026",
      "2026-09-01T12:00:00Z",
      "",
    ]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, date: invalidDate },
        }).success,
      ).toBe(false);

      expect(
        analysisSchema.safeParse({
          ...base,
          dates: [{ date: invalidDate, context: "termin" }],
        }).success,
      ).toBe(false);
    }
  });

  it("validates ISO 639-1 language codes", () => {
    const base = createValidAnalysis();

    for (const lang of ["pl", "en", "de", "fr"]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, language: lang },
        }).success,
      ).toBe(true);
    }

    for (const invalidLang of [
      "zz",
      "xx",
      "PL",
      "pol",
      "en-US",
      "p",
      "",
      "12",
      " pl",
    ]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          document: { ...base.document, language: invalidLang },
        }).success,
      ).toBe(false);
    }
  });

  it("validates ISO 4217 currencies and allows finite negative/zero amounts", () => {
    const base = createValidAnalysis();

    for (const amount of [
      { value: 0, currency: "PLN", context: "rabat" },
      { value: -500.25, currency: "EUR", context: "korekta" },
      { value: 199.99, currency: "USD", context: "subskrypcja" },
      { value: 42, currency: "GBP", context: "opłata" },
      { value: 42, currency: "XAU", context: "złoto" },
      { value: 10, currency: "CHF", context: "prowizja" },
      { value: 100, currency: "CZK", context: "dostawa" },
    ]) {
      expect(
        analysisSchema.safeParse({ ...base, amounts: [amount] }).success,
      ).toBe(true);
    }

    for (const invalidCurrency of [
      "pln",
      "zł",
      "EURO",
      "123",
      "",
      "ZZZ",
      "XXX",
      " PLN",
    ]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          amounts: [{ value: 10, currency: invalidCurrency, context: "test" }],
        }).success,
      ).toBe(false);
    }

    for (const invalidValue of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "100",
    ]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          amounts: [{ value: invalidValue, currency: "PLN", context: "test" }],
        }).success,
      ).toBe(false);
    }
  });

  it("accepts non-empty summary without naive sentence counting and rejects blank summary", () => {
    const base = createValidAnalysis();

    expect(
      analysisSchema.parse({
        ...base,
        summary: "  Krótkie podsumowanie dot. sp. z o.o. nr 1.5.  ",
      }).summary,
    ).toBe("Krótkie podsumowanie dot. sp. z o.o. nr 1.5.");

    for (const invalidSummary of ["", "   \n\t  "]) {
      expect(
        analysisSchema.safeParse({ ...base, summary: invalidSummary }).success,
      ).toBe(false);
    }
  });

  it("enforces keyPoints length of 0 or 3 to 7", () => {
    const base = createValidAnalysis();
    const makePoints = (count: number) =>
      Array.from({ length: count }, (_, index) => `Punkt ${index + 1}`);

    for (const validCount of [0, 3, 5, 7]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          keyPoints: makePoints(validCount),
        }).success,
      ).toBe(true);
    }

    for (const invalidCount of [1, 2, 8, 10]) {
      expect(
        analysisSchema.safeParse({
          ...base,
          keyPoints: makePoints(invalidCount),
        }).success,
      ).toBe(false);
    }
  });

  it("requires every array field and rejects missing arrays", () => {
    const base = createValidAnalysis() as Record<string, unknown>;

    for (const key of [
      "keyPoints",
      "entities",
      "amounts",
      "dates",
      "keywords",
    ]) {
      const missing = { ...base };
      delete missing[key];
      expect(analysisSchema.safeParse(missing).success).toBe(false);
    }

    const entitiesBase = createValidAnalysis();
    expect(
      analysisSchema.safeParse({
        ...entitiesBase,
        entities: { organizations: [] },
      }).success,
    ).toBe(false);

    expect(
      analysisSchema.safeParse({
        ...entitiesBase,
        entities: { people: [] },
      }).success,
    ).toBe(false);
  });

  it("strips unexpected extra keys from parsed output", () => {
    const withExtra = {
      ...createValidAnalysis(),
      unexpectedField: "ignored",
    };

    const parsed = analysisSchema.parse(withExtra) as Record<string, unknown>;
    expect("unexpectedField" in parsed).toBe(false);
  });

  it("produces JSON Schema for contentSchema without backend-owned document fields", () => {
    const jsonSchema = z.toJSONSchema(contentSchema) as {
      properties?: {
        document?: {
          properties?: Record<string, unknown>;
          required?: string[];
        };
      };
    };

    const documentProps = jsonSchema.properties?.document?.properties ?? {};
    const documentRequired = jsonSchema.properties?.document?.required ?? [];

    expect("fileName" in documentProps).toBe(false);
    expect("pages" in documentProps).toBe(false);
    expect(documentRequired).toEqual(["language", "type", "title", "date"]);
  });
});
