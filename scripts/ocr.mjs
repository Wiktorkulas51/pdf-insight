import { mkdirSync, copyFileSync, readdirSync } from "node:fs";
const target = "public/ocr/";
mkdirSync(target, { recursive: true });
const copy = (from, name) =>
  copyFileSync("node_modules/" + from + "/" + name, target + name);
for (const lang of ["pol", "eng"])
  copy(
    "@tesseract.js-data/" + lang + "/4.0.0_best_int",
    lang + ".traineddata.gz",
  );
for (const name of readdirSync("node_modules/tesseract.js-core").filter((n) =>
  n.endsWith("lstm.wasm.js"),
))
  copy("tesseract.js-core", name);
copy("tesseract.js/dist", "worker.min.js");
