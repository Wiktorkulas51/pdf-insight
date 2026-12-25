import { z } from "zod";

const supportedCurrencies: ReadonlySet<string> | null =
  typeof Intl.supportedValuesOf === "function"
    ? new Set(Intl.supportedValuesOf("currency"))
    : null;

// Intl omits some ISO 4217 fund, metal and accounting codes.
const additionalCurrencyCodes = new Set(
  "BOV CHE CHW CLF COU MXV USN UYI UYW VED XAU XBA XBB XBC XBD XPD XPT XAG XTS".split(
    " ",
  ),
);
const currencyNames =
  supportedCurrencies === null
    ? new Intl.DisplayNames("en", { type: "currency", fallback: "none" })
    : null;

function isSupportedCurrency(code: string): boolean {
  return (
    code !== "XXX" &&
    (additionalCurrencyCodes.has(code) ||
      (supportedCurrencies?.has(code) ?? currencyNames?.of(code) !== undefined))
  );
}

const isoLanguageCodes = new Set(
  (
    "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy " +
    "da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz " +
    "ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv " +
    "mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu " +
    "rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty " +
    "ug uk ur uz ve vi vo wa wo xh yi yo za zh zu"
  ).split(" "),
);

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
  .refine(
    (code) => isoLanguageCodes.has(code),
    "Kod języka musi być zgodny z ISO 639-1 (np. pl, en).",
  );

export const isoCurrencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Kod waluty musi być zgodny z ISO 4217 (np. PLN, EUR).")
  .refine(
    (code) => /^[A-Z]{3}$/.test(code) && isSupportedCurrency(code),
    "Nieznany kod waluty ISO 4217.",
  );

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
