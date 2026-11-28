# Trenażer – IRONMAN Hamburg

Darmowy symulator jazdy po trasie rowerowej **IRONMAN Hamburg** dla trenażera **Wahoo KICKR CORE 2** (wersja Zwift Cog & Click), manetek **Zwift Click v2** i pulsometru **Garmin**. Działa w przeglądarce na iPhonie (darmowa aplikacja Bluefy), bez instalowania czegokolwiek z App Store poza nią i bez żadnych opłat.

## Co pokazuje ekran

- **Nachylenie terenu** w kolorze: zielony = płasko, żółty/pomarańczowy/czerwony = podjazd, niebieski = zjazd. Pod spodem informacja o najbliższym podjeździe.
- **Profil najbliższych 3 km** z nachyleniem co 500 m oraz **profil całej trasy** z Twoją pozycją.
- Prędkość (z modelu fizycznego), moc (średnia z 3 s), tętno, kadencja, bieg, dystans i dystans do mety, czas jazdy, prognoza czasu na mecie.
- **Średnie**: moc, prędkość, tętno oraz NP (moc znormalizowana). Po każdej pętli pokazuje międzyczas.
- Po mecie podsumowanie z międzyczasami pętli. Ustawienia → „Poprzednie jazdy” pokazuje historię.

## Jak jeździć (iPhone)

1. Zainstaluj darmową aplikację **Bluefy – Web BLE Browser** z App Store. Safari nie obsługuje Bluetooth na stronach, Bluefy tak.
2. Otwórz w Bluefy adres aplikacji (GitHub Pages, patrz niżej) i dodaj go do zakładek.
3. Na czas jazdy ustaw w iPhonie *Ustawienia → Ekran i jasność → Autoblokada → Nigdy* i podłącz ładowarkę.
4. Zamknij Zwift i aplikację Wahoo. Trenażerem może sterować tylko jedna aplikacja naraz.
5. Połącz sprzęt:
   - „Trenażer” → wybierz KICKR,
   - „Tętno” → wybierz pulsometr Garmina,
   - „Manetka” → wybierz **prawy** kontroler Zwift Click.
6. Na zegarku Garmina uruchom aktywność **Rower stacjonarny / Jazda wirtualna**. Pulsometr i KICKR (jako miernik mocy, przez ANT+) paruj z zegarkiem. To zegarek zapisuje trening dla Garmina.
7. Naciśnij **Start** w aplikacji. Po mecie zapisz aktywność na zegarku. Trafi do Garmin Connect (liczy się do Training Status) i automatycznie na Stravę.

W Garminie i na Stravie zgadzają się moc, tętno, kadencja i czas. Dystansu i prędkości z symulatora tam nie będzie, bo zegarek nie zna wirtualnej trasy. Pełne dane z trasy (prędkość, średnie, międzyczasy pętli) są w podsumowaniu i historii w aplikacji.

> Dlaczego zegarek? Garmin wlicza do Training Status tylko treningi z własnych urządzeń i z kilku partnerów (Zwift, Rouvy, TrainerRoad itd.). Prywatna aplikacja nie może wysłać tam treningu tak, żeby się liczył. Zegarek nagrywający równolegle rozwiązuje to za darmo, a połączenie Garmin → Strava przenosi trening na Stravę.

## Biegi

- **„+”** na prawej manetce = cięższy bieg, **„B”** = lżejszy. Przytrzymanie przycisku zmienia kilka biegów. Przyciski −/+ na ekranie działają zawsze.
- Biegów jest 24, z przełożeniami od 1,0 (jak 34×34) do 4,8 (jak 53×11). Aplikacja po kilku sekundach kręcenia sama wylicza fizyczne przełożenie z Zwift Cog i do niego dopasowuje opór.
- **Nie aktualizuj firmware manetek** w aplikacji Zwift. Nowsze wersje mogą zablokować współpracę z innymi aplikacjami.
- Jeśli połączysz lewą manetkę, będzie działać z krótkimi przerwami mniej więcej co minutę (blokada Zwift). Prawa działa bez przerw.

## Trasa

Trasa pochodzi z **oficjalnego pliku GPX organizatora** (`IMHH26_Bike_v0.2_2Runden.gpx`): **2 pętle × 88,52 km = 177,05 km**. Przebieg jednej pętli:

1. Start przy Glockengießerwall, potem Speicherstadt i port.
2. Krótki podjazd do Altony (Kirchenstraße): od ~4,7 km, 350 m przy ~4%. To jedyny wyraźny podjazd na pętli.
3. Pętla zachodnia przez Ottensen i Othmarschen (Klein Flottbeker Weg), powrót falującą Elbchaussee, zjazd do Fischmarkt.
4. Port, Borgfelde, Rothenburgsort, Billbrook.
5. Wał Łaby (Hauptdeich) przez Tatenberg, Spadenland, Ochsenwerder i Warwisch do Howe.
6. Pętla w Kirchwerder (Kirchenheerweg, Kirchwerder Hausdeich, Kirchwerder Landweg) i powrót wałem do centrum.
7. Agrafka przy Deichtorplatz (~87,5 km, aplikacja zwalnia tam do 18 km/h), meta pętli przy Glockengießerwall.

Wysokości w pliku GPX są zaokrąglone do pełnych metrów, więc profil to średnia z pliku i modelu terenu EU-DEM 25 m, wygładzona. Wychodzi około **218 m przewyższenia na pętlę (436 m łącznie)**, nachylenia od −4,7% do +5,2%. Dla porównania Rouvy podaje 212 m dla pierwszej pętli, a BestBikeSplit 544 m na całą trasę. Aplikacja publikuje tylko profil wysokości, bez współrzędnych trasy.

Gdy organizator wyda nowszą wersję GPX, wczytaj ją w *Ustawienia → Trasa → Wczytaj*. Plik musi mieć wysokości. Jeśli zawiera obie pętle, aplikacja sama je rozpozna.

## Ustawienia

- **Masa ciała i roweru**: wpływają na prędkość i opór na podjazdach.
- **Pozycja**: czasowa (CdA 0,25), szosowa w dolnym chwycie (0,30) albo na klamkach (0,36).
- **Realizm podjazdów**: 100% = jak w rzeczywistości. Zmniejsz, jeśli podjazdy są wyraźnie za ciężkie.
- **Tryb demo**: symulowany trenażer i pulsometr, żeby obejrzeć aplikację bez sprzętu. Strzałki ↑/↓ zmieniają moc wirtualnego zawodnika.
- **Diagnostyka**: dziennik połączeń. Przy problemie użyj „Kopiuj dziennik” i wklej go Claude'owi.

Niedokończona jazda zapisuje się co 5 s. Po ponownym otwarciu strony można ją wznowić.

## Publikacja (GitHub Pages, za darmo)

1. W GitHub Desktop: *File → Add local repository* → wskaż folder `Trenazer CLAUDE` → *Publish repository*. Odznacz „Keep this code private”, bo darmowe GitHub Pages wymagają publicznego repozytorium.
2. Na github.com w repozytorium: *Settings → Pages → Build and deployment*:
   - Source: *Deploy from a branch*,
   - Branch: `main`,
   - folder `/docs` → *Save*.
3. Po około minucie aplikacja jest pod adresem `https://<twoj-login>.github.io/<nazwa-repozytorium>/`. Ten adres otwierasz w Bluefy.

## Dla programisty

```
npm test             # testy (Node 20+)
npm run serve        # podgląd lokalny: http://localhost:8080 (włącz tryb demo)
npm run build:route  # przebudowa profilu z oficjalnego GPX (tools/source/, poza repozytorium) + EU-DEM
```

- `docs/`: cała aplikacja (statyczna, bez zależności), publikowana przez GitHub Pages.
  - `js/ble/`: Bluetooth (FTMS trenażera, pulsometr, Zwift Click v2),
  - `js/sim/`: fizyka, biegi, sterowanie oporem, trasa, sesja, tryb demo,
  - `js/ui/`: wykresy profilu i formatowanie,
  - `route/hamburg.json`: profil wysokości jednej pętli (co 25 m) i liczba pętli.
- `tools/`: budowanie profilu trasy i lokalny serwer. Oficjalny plik GPX leży w `tools/source/`, poza repozytorium.
- `test/`: testy jednostkowe.

**Sterowanie oporem.** Trenażer pracuje w trybie symulacji FTMS i dostaje nachylenie oraz współczynnik oporu powietrza. Wirtualny bieg zmienia te wartości tak, żeby przy danej kadencji moc była taka, jak na prawdziwym rowerze w tym biegu:

- współczynnik powietrza ×k³,
- nachylenie ×k,
- gdzie k = przełożenie wirtualne / fizyczne.

Prędkość na ekranie liczy model fizyczny na podstawie zmierzonej mocy.

**Do sprawdzenia przy pierwszej jeździe na prawdziwym sprzęcie:** czy KICKR przyjmuje parametry symulacji, czy manetka łączy się z Bluefy i jak opór „czuje się” w biegach. Masa, którą przyjmuje trenażer, to założenie (75 kg). Jeśli podjazdy są wyraźnie za ciężkie lub za lekkie, zmień „Realizm podjazdów” albo zgłoś to z dziennikiem.
