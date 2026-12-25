import type { Analysis } from "./schema";
export type References = { amounts: number[][]; dates: number[][] };
const months =
  "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia".split(
    " ",
  );

function datePattern(date: string) {
  const [year, month, day] = date.split("-");
  return new RegExp(
    String.raw`\b(?:${date}|0?${+day}[./]0?${+month}[./]${year}|0?${+day} ${months[+month - 1]} ${year})\b`,
    "i",
  );
}
function moneyPattern(value: number, currency: string) {
  const [integer, fraction] = String(value).split(".");
  if (!/^-?\d+$/.test(integer)) return /$^./;
  const number =
    integer.replace(/\B(?=(\d{3})+(?!\d))/g, " ?") +
    (fraction ? "[.,]" + fraction + "0*" : "(?:[.,]0{1,2})?");
  const unit =
    currency === "PLN"
      ? "(?:PLN|zł)"
      : currency === "EUR"
        ? "(?:EUR|€)"
        : currency;
  return new RegExp(
    "(?<![\\d.,-])" +
      (integer.length % 3 === 0 ? "(?<!\\d )" : "") +
      number +
      " ?" +
      unit +
      "(?!\\p{L})",
    "iu",
  );
}
// A page link indicates a literal match, never a model-generated citation.
export function references(text: string, a: Analysis): References {
  const parts = text
    .split(/^--- Strona \d+ ---$/m)
    .slice(1)
    .map((s) => s.replace(/\s+/g, " "));
  if (parts.length !== a.document.pages) return { dates: [], amounts: [] };
  const find = (pattern: RegExp) =>
    parts.flatMap((s, i) => (pattern.test(s) ? [i + 1] : []));
  return {
    dates: a.dates.map((d) => find(datePattern(d.date))),
    amounts: a.amounts.map((v) => find(moneyPattern(v.value, v.currency))),
  };
}
