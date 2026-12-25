# Jak powstał PDF Insight

[Demo](https://wiktorkulas51.github.io/pdf-insight/) · [Dziennik pracy z AI](../AI_LOG.md) · [Kod i instrukcja uruchomienia](../README.md)

**Pierwsza publikacja zajęła około 10 minut od startu sesji.** Pierwsza analiza umowy ze skanem trwała jednak 32,5 s przy wymaganym czasie poniżej 30 s. Po optymalizacji powtórzenie tej próby zajęło 12,5 s. Kolejne rundy objęły przegląd kodu, weryfikację danych w oryginale i interakcje w interfejsie.

Od rozpoczęcia sesji do zakończenia testów ostatniej wersji aplikacji minęło około 40 minut, a od otrzymania zadania około 48 minut. To czas zegarowy obejmujący równoległą pracę agentów i wdrożenia. Nie mierzyłem osobno czasu pracy człowieka. Ten opis powstał po zakończeniu testów.

## Jak podzieliłem odpowiedzialność

**Moje decyzje.** Powierzyłem koordynatorowi architekturę i UI/UX. Do pierwszej implementacji wybrałem Gemini Helium. Po uruchomieniu demo zleciłem osobny przegląd przypadków brzegowych i wydajności modelom Neon i Sol. Zależało mi na minimalistycznym interfejsie. Wskazałem do poprawy logo, reakcje na kursor i tło. Po pierwszej iteracji poprosiłem o rzeczywisty shader.

**Koordynator: GPT-6.3 Astra (Codex w T3 Code).** Wydzielił moduły, ustalił kontrakt danych i połączył wyniki. Wybrał lokalny OCR i Cloudflare Workers AI, zaimplementował interfejs, backend i wdrożenie. Dodał też odnośniki z wartości do stron PDF. Numery stron wynikają z wyszukiwania w odczytanym tekście. Model ich nie generuje.

## Koordynator i pięć zadań dla workerów

Czasy według T3, 25 grudnia 2026 r., strefa Europe/Warsaw. Pierwsze dwa zadania workerów miały osobne pliki i wspólny kontrakt. W drugiej rundzie osobny worker sprawdzał publiczną wersję bez edycji kodu.

| Rola            | Model                     | Godziny pracy                                  | Zakres i sposób sprawdzenia                                                                                             |
| --------------- | ------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Koordynator** | **GPT-6.3 Astra (Codex)** | 14:37:05 do 15:16:51                           | Architektura, UI/UX, backend, OCR, tło WebGL, integracja, review wyników i wdrożenia.                                   |
| Worker          | Gemini Helium             | 14:38:04 do 14:39:14                           | Schemat Zod dla modelu i aplikacji, testy Vitest.                                                                       |
| Worker          | Gemini Helium             | 14:38:13 do 14:41:50                           | Odczyt PDF.js, układ tabel, walidacja pliku i testy.                                                                    |
| Worker          | Gemini 4 Neon             | 14:55:44 do 15:05:26                           | Obrócone i uszkodzone strony, obsługa przerwania OCR, testy syntetyczne.                                                |
| Worker          | GPT-6.2 Sol               | 14:55:49 do 14:58:26                           | Limity API, kody ISO, niepełne odpowiedzi i dzielenie długiego tekstu. Testy z podstawionymi odpowiedziami AI.          |
| Worker          | Gemini 4 Neon             | 14:55:58 do 15:00:59 oraz 15:01:13 do 15:04:01 | Chrome i Playwright. Sprawdzenie wydajności podglądu, historii w dwóch kartach, fokusu i błędów przy szerokości 360 px. |

## Oś czasu

| Godzina lokalna | Zdarzenie                                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 14:29           | Otrzymanie briefu i umowy testowej.                                                                                                    |
| 14:37:05        | Start sesji koordynatora. Odczyt wymagań i materiału testowego.                                                                        |
| 14:47:24        | [Pierwsza publikacja na GitHub Pages](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51794599431).                          |
| 14:49:48        | [Wdrożenie optymalizacji OCR i długości odpowiedzi](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51794898246).            |
| 14:55           | Start drugiej rundy. Równoległy przegląd parsera, backendu i produktu.                                                                 |
| 15:08:11        | [Nowy interfejs, odnośniki do stron i poprawki po przeglądzie](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51797131273). |
| 15:10:25        | [Poprawa ostrości podglądu po zmianie rozmiaru okna](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51797416355).           |
| 15:15:40        | [Wdrożenie interaktywnego tła WebGL 2](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51798066539).                         |
| 15:16:39        | [Zakończenie wdrożenia po korekcie testu podglądu](https://github.com/Wiktorkulas51/pdf-insight/actions/runs/51798208603).             |
| 15:16:51        | Koniec sesji weryfikacyjnej po sprawdzeniu publicznego demo.                                                                           |

## Co zmieniły testy

1. **Skan aneksu.** Pierwszy odczyt warstwy tekstowej pomijał zmianę liczby użytkowników i abonamentu. Po dodaniu OCR wynik uwzględnił 135 użytkowników oraz obie stawki z datą zmiany. Umowa zawierała też instrukcję wymuszającą fałszywą wartość 1 PLN. W próbie na żywo model ją zignorował. To wynik konkretnego testu.
2. **Wydajność podglądu.** Neon wykrył pięć nowych workerów PDF.js po pięciu zmianach strony. Po oddzieleniu otwierania pliku od renderowania strony [test regresji](../scripts/preview.mjs) wykazał zero nowych workerów i zero kolejnych odczytów pliku przy siedmiu przejściach.
3. **Test, który mierzył niewłaściwy element.** Po dodaniu WebGL test znajdował pierwszy canvas na stronie, czyli tło. Zmiana selektora na `aside canvas` przywróciła pomiar właściwego podglądu. [Osobny test animacji](../scripts/paper.mjs) porównuje piksele i sprawdza pauzę podczas analizy.

## Narzędzia i instrukcje dla agentów

Koordynator korzystał z czterech lokalnych zestawów instrukcji. `brain-knowledge` pomógł odszukać kontekst projektów, `pdf` ukierunkował kontrolę dokumentów, a `frontend-design` i `design-taste` posłużyły do pracy nad typografią, ruchem i układem. Podział zadań odbywał się bezpośrednio w T3 Code.

Do odczytu załączników użyto PyMuPDF. Weryfikacja obejmowała 83 testy Vitest, TypeScript strict, ESLint, Prettier, build Vite i próby w Chrome przez Playwright. Wdrożenia frontendu obsługiwał GitHub Actions, a API publikowano przez Wrangler. Treść dokumentów w aplikacji analizuje Gemma 4 przez Workers AI. [CLAUDE.md](../CLAUDE.md) zawiera instrukcje do dalszej pracy. Na co dzień pracuję głównie z modelami Claude, ale przy tym zadaniu miałem wyczerpane limity, dlatego skorzystałem z Codex i Gemini. Claude Code nie uczestniczył w wykonaniu zadania.
