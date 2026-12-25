import { z } from "zod";

const supportedCurrencies: ReadonlySet<string> | null =
  typeof Intl.supportedValuesOf === "function"
    ? new Set(Intl.supportedValuesOf("currency"))
    : null;

function isSupportedCurrency(code: string): boolean {
  return supportedCurrencies === null ? true : supportedCurrencies.has(code);
}

const nonEmptyStringSchema = z
  .string()
  .trim()
  .min(1, "Pole tekstowe nie może być puste.");

export const documentTypeSchema = z.enum([
  "faktura",
  "umowa",
  "oferta",
  "raport",
  "inne",
]);

export const isoDateSchema = z.iso.date({
  error: "Data musi być poprawną datą w formacie ISO 8601 (RRRR-MM-DD).",
});

export const isoLanguageSchema = z
  .string()
  .regex(/^[a-z]{2}$/, "Kod języka musi być zgodny z ISO 639-1 (np. pl, en).");

export const isoCurrencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Kod waluty musi być zgodny z ISO 4217 (np. PLN, EUR).")
  .refine(isSupportedCurrency, "Nieznany kod waluty ISO 4217.");

export const documentContentSchema = z.object({
  language: isoLanguageSchema,
  type: documentTypeSchema,
  title: nonEmptyStringSchema.nullable(),
  date: isoDateSchema.nullable(),
});

export const documentSchema = documentContentSchema.extend({
  fileName: nonEmptyStringSchema,
  pages: z
    .number()
    .int("Liczba stron musi być liczbą całkowitą.")
    .positive("Liczba stron musi być większa od zera."),
});

export const entitiesSchema = z.object({
  organizations: z.array(nonEmptyStringSchema),
  people: z.array(nonEmptyStringSchema),
});

export const amountSchema = z.object({
  // Zero and negative values are valid for credit notes and corrective invoices.
  value: z.number().finite("Kwota musi być skończoną liczbą."),
  currency: isoCurrencySchema,
  context: nonEmptyStringSchema,
});

export const dateEntrySchema = z.object({
  date: isoDateSchema,
  context: nonEmptyStringSchema,
});

// Allow an empty array when the source document has no extractable key points.
export const keyPointsSchema = z
  .array(nonEmptyStringSchema)
  .refine(
    (items) => items.length === 0 || (items.length >= 3 && items.length <= 7),
    "Lista kluczowych punktów musi być pusta albo zawierać od 3 do 7 pozycji.",
  );

// AI payload schema without backend-owned file metadata (fileName, pages).
export const contentSchema = z.object({
  document: documentContentSchema,
  // Do not count sentences naively because abbreviations and decimal numbers break splitting.
  summary: z.string().trim().min(1, "Podsumowanie nie może być puste."),
  keyPoints: keyPointsSchema,
  entities: entitiesSchema,
  amounts: z.array(amountSchema),
  dates: z.array(dateEntrySchema),
  keywords: z.array(nonEmptyStringSchema),
});

export const analysisSchema = contentSchema.extend({
  document: documentSchema,
});

export type DocumentType = z.infer<typeof documentTypeSchema>;
export type AnalysisAmount = z.infer<typeof amountSchema>;
export type AnalysisDate = z.infer<typeof dateEntrySchema>;
export type AnalysisEntities = z.infer<typeof entitiesSchema>;
export type AnalysisDocumentContent = z.infer<typeof documentContentSchema>;
export type AnalysisDocument = z.infer<typeof documentSchema>;
export type AnalysisContent = z.infer<typeof contentSchema>;
export type Analysis = z.infer<typeof analysisSchema>;
