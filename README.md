# PDF Insight

[Otwórz demo](https://wiktorkulas51.github.io/pdf-insight/) · [Jak powstał projekt](docs/PROCESS.md) · [Dziennik pracy z AI](AI_LOG.md) · [GitHub Actions](https://github.com/Wiktorkulas51/pdf-insight/actions)

Przeciągnij PDF albo kliknij **Wypróbuj na przykładzie**. Porównaj podsumowanie z oryginałem, sprawdź kwoty i daty w zakładce **Dane**, pobierz JSON. Przykład to [fikcyjna oferta](public/oferta.pdf) analizowana na żywo.

![Wgrywanie PDF i przykład do analizy](docs/home.png)

![Wynik analizy z podglądem oryginalnej oferty](docs/example.png)

## Od pliku do JSON

1. **React 19, TypeScript strict, Vite.** GitHub Pages serwuje jedną stronę pod `/pdf-insight/`. Zakładki są stanem widoku. Brak tras wymagających przekierowań. Vite generuje URL workera PDF.js z uwzględnieniem ścieżki bazowej.
2. **Odczyt w przeglądarce.** [PDF.js](src/lib/pdf.ts) sprawdza strukturę dokumentu po walidacji typu, nagłówka i rozmiaru. Położenie tekstu pomaga odtworzyć wiersze tabel. [Tesseract.js](src/lib/ocr.ts) uruchamia się tylko dla stron bez tekstu. Modele językowe i silnik są serwowane z tej samej domeny.
3. **[Cloudflare Worker](worker/index.ts).** Przeglądarka wysyła tekst, nazwę pliku, rozmiar i liczbę stron. Do Gemma 4 przez Workers AI trafia tekst. Natywne powiązanie `AI` uwierzytelnia wywołanie bez klucza API w kodzie. Worker nie zapisuje treści w bazie ani w logach aplikacji.
4. **[Analiza](worker/analyze.ts).** Powyżej 45 000 znaków części są analizowane równolegle. Kolejne wywołanie scala wyniki w kolejności dokumentu. Tekst jest serializowany jako dane użytkownika oddzielnie od instrukcji systemowych. Model nie ma narzędzi. Nazwę i liczbę stron dopisuje backend z metadanych.
5. **[Wspólny schemat Zod](src/lib/schema.ts).** Błędny JSON lub naruszenie schematu wywołuje jedną dodatkową próbę na danym etapie. Po drugiej porażce API zwraca błąd. Frontend sprawdza wynik ponownie przed wyświetleniem. Podgląd, kopiowanie i pobieranie korzystają z tej samej serializacji.

## Sprawdzanie źródeł

W zakładce **Dane** wybierz numer strony obok kwoty lub daty. Aplikacja wyszukuje zapis wartości w tekście stron w przeglądarce. Nie pyta modelu o numery stron. Pokazuje do czterech dopasowań. Zgodność zapisu nie przesądza o zgodności kontekstu, zwłaszcza gdy ta sama kwota pojawia się kilka razy. Linków może zabraknąć przy nietypowym formacie lub błędzie OCR. Historia nie zawiera pliku ani indeksu stron.

Podgląd korzysta z jednej instancji dokumentu PDF.js podczas zmiany stron. Zmiana strony anuluje poprzednie renderowanie. Zakładki obsługują strzałki oraz Home i End. Przełącznik w stopce pozwala wyłączyć zapisywanie następnych wyników. Preferencja pozostaje po przeładowaniu strony.

## Animacja tła

[Shader WebGL 2](src/components/paper.frag) oblicza kształt i cieniowanie warstw, reaguje na pozycję kursora oraz przeciąganie dokumentu. [Renderer](src/components/paperRenderer.ts) ogranicza rozdzielczość do około 1,25 mln pikseli i wstrzymuje animację na czas analizy oraz po ukryciu karty. Ustawienie ograniczenia ruchu pozostawia nieruchome tło. Przy braku WebGL działa wariant CSS.

Przy działającym frontendzie `npm run test:paper` porównuje fragmenty ekranu w Chromium, sprawdza pauzę i wznowienie oraz dostęp do formularza bez WebGL. Test przechwytuje żądanie analizy lokalnie.

## Uruchomienie lokalne

Wymagane Node.js 22.23+, npm i konto Cloudflare z Workers AI. W katalogu projektu uruchom:

```sh
npm ci
npx wrangler login
npx wrangler dev --port 8787 --var ORIGIN:http://localhost:5188
```

W drugim terminalu skopiuj `.env.example` do `.env.local` i wykonaj `npm run dev`. Otwórz http://localhost:5188/pdf-insight/. Jedyna zmienna frontendu, `VITE_API_URL`, wskazuje pełny adres endpointu z końcówką `/analyze`. Nawet w trybie lokalnym analiza korzysta z zasobów konta Cloudflare. Do prób używaj fikcyjnych danych.

## Testy i publikacja

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run smoke
```

Testy Vitest działają bez sieci. Przy uruchomionym lokalnie frontendzie polecenie `npm run test:preview` tworzy 12-stronicowy PDF w Chromium, podstawia odpowiedź API i sprawdza nawigację, odnośnik do kwoty, fokus, liczbę workerów i odczytów pliku. Test nie wywołuje AI.

Opcjonalny [test Playwright](scripts/smoke.mjs) wykonuje prawdziwą analizę przykładu na publicznym demo, sprawdza limit 30 sekund, szerokość 360 px, błędny plik, eksport i historię po odświeżeniu. Adres można zmienić przez `DEMO_URL`. Zainstalowany Chrome można wybrać przez `CHROME_CHANNEL=chrome`.

W pomiarach w Chrome na publicznym demo 25.12.2026 przykładowa oferta zajęła 9,1 s, a 12-stronicowa umowa ze skanem 17,8 s od wskazania pliku do wyniku. To pojedyncze pomiary. Szybkość zależy od sieci, urządzenia, obciążenia AI i liczby stron.

[Workflow Pages](.github/workflows/pages.yml) wykonuje lint, testy i build, a następnie publikuje artefakt z main. Backend wdraża się osobno poleceniem `npm run deploy:api` po zalogowaniu do Cloudflare. Przy własnym wdrożeniu zmień `ORIGIN` w [wrangler.jsonc](wrangler.jsonc) na adres bez ścieżki, ustaw właściwy URL workera w workflow i dopasuj `base` w konfiguracji Vite. W ustawieniach Pages wybierz GitHub Actions.

## Ograniczenia i prywatność

- Jeden PDF do 10 MB, 200 stron i 180 000 znaków. Pliki z hasłem nie są obsługiwane. Worker przyjmuje wyłącznie JSON do 800 000 bajtów. Rozmiar oryginału jest sprawdzany w przeglądarce, serwer ma dostęp tylko do deklaracji i rozmiaru żądania.
- OCR obejmuje do sześciu stron bez warstwy tekstowej, języki polski i angielski. Tekst w obrazach na stronach z innym tekstem może zostać pominięty. Widok ostrzega o stronach bez odczytu. Układ tabel, pieczęcie i słaba jakość skanu mogą zaburzyć wynik.
- Model wybiera istotne informacje. Walidacja struktury nie gwarantuje prawdziwości, liczby zdań ani odporności na każdą instrukcję wewnątrz PDF. Sprawdź wartości z oryginałem.
- CORS dopuszcza domenę demo. Limit wynosi 5 żądań na minutę na IP w danej lokalizacji Cloudflare. CORS nie zastępuje uwierzytelniania. Po wyczerpaniu dostępnej puli AI usługa może być czasowo niedostępna.
- Przy włączonej historii ostatnie pięć wyników z nazwami plików trafia do localStorage. Usuń je w Historii, zwłaszcza na wspólnym urządzeniu. Plik PDF nie jest zapisywany w historii. Nie przesyłaj dokumentów, których treści nie możesz udostępnić dostawcy AI.
