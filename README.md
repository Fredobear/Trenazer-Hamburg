# Trenażer – IRONMAN Hamburg

Darmowy symulator jazdy po trasie rowerowej **IRONMAN Hamburg** dla trenażera **Wahoo KICKR CORE 2** (wersja Zwift Cog & Click), manetek **Zwift Click v2** i pulsometru **Garmin**. Działa w przeglądarce na iPhonie (darmowa aplikacja Bluefy), bez instalowania czegokolwiek z App Store poza nią i bez żadnych opłat.

## Co pokazuje ekran

- **Nachylenie terenu** w kolorze: zielony = płasko, żółty/pomarańczowy/czerwony = podjazd, niebieski = zjazd. Pod spodem informacja o najbliższym podjeździe.
- **Profil najbliższych 3 km** z nachyleniem co 500 m oraz **profil całej trasy** z Twoją pozycją.
- Prędkość (z modelu fizycznego), moc (średnia z 3 s), tętno, kadencja, bieg z przełożeniem, dystans i dystans do mety, czas jazdy, prognoza czasu na mecie.
- **Zakręty**: przed ostrymi zakrętami i agrafką prędkość spada jak na prawdziwej trasie. Pod prędkością pojawia się napis „zakręt za 120 m · max 28 km/h”, a na wykresie najbliższych kilometrów żółta przerywana linia z tą prędkością.
- **Średnie**: moc, prędkość, tętno oraz NP (moc znormalizowana). Po każdej pętli pokazuje międzyczas.
- Po mecie podsumowanie z międzyczasami pętli. Ustawienia → „Poprzednie jazdy” pokazuje historię.

## Jak jeździć (iPhone)

1. Zainstaluj darmową aplikację **Bluefy – Web BLE Browser** z App Store. Safari nie obsługuje Bluetooth na stronach, Bluefy tak.
2. Otwórz w Bluefy adres aplikacji (GitHub Pages, patrz niżej) i dodaj go do zakładek.
3. Na czas jazdy ustaw w iPhonie *Ustawienia → Ekran i jasność → Autoblokada → Nigdy* i podłącz ładowarkę.
4. Zamknij Zwift i aplikację Wahoo. Trenażerem może sterować tylko jedna aplikacja naraz.
5. Połącz sprzęt:
   - „Trenażer” → wybierz KICKR. Po chwili pojawi się komunikat „natywne biegi – zmiana biegu działa od razu”,
   - „Tętno” → wybierz pulsometr Garmina. Może być jednocześnie połączony z zegarkiem (przez ANT+) i z aplikacją (przez Bluetooth),
   - „Manetka” → wybierz **prawy** kontroler „Zwift Click”, nie trenażer.
6. Na zegarku Garmina uruchom aktywność **Rower stacjonarny / Jazda wirtualna**. Pulsometr i KICKR paruj z zegarkiem. To zegarek zapisuje trening dla Garmina. Nie włączaj na zegarku sterowania trenażerem (ustawianie oporu, mocy, trasy), bo wtedy zegarek przejmie opór i biegi z aplikacji przestaną działać.
7. Naciśnij **Start** w aplikacji. Po mecie zapisz aktywność na zegarku. Trafi do Garmin Connect (liczy się do Training Status) i automatycznie na Stravę.

W Garminie i na Stravie zgadzają się moc, tętno, kadencja i czas. Dystans i prędkość zegarek bierze z trenażera, a nie z wirtualnej trasy, więc trochę różnią się od aplikacji. W pierwszym teście zegarek pokazał 2,10 km i 34,6 km/h, a aplikacja 1,90 km i 35,8 km/h. Zegarek nagrywał przy tym 27 s dłużej. Pełne dane z trasy (prędkość, średnie, międzyczasy pętli) są w podsumowaniu i historii w aplikacji.

> Dlaczego zegarek? Garmin wlicza do Training Status tylko treningi z własnych urządzeń i z kilku partnerów (Zwift, Rouvy, TrainerRoad itd.). Prywatna aplikacja nie może wysłać tam treningu tak, żeby się liczył. Zegarek nagrywający równolegle rozwiązuje to za darmo, a połączenie Garmin → Strava przenosi trening na Stravę.

## Biegi

- **„+”** na prawej manetce = cięższy bieg, **„B”** = lżejszy. Przytrzymanie przycisku zmienia kilka biegów. Przyciski −/+ na ekranie działają zawsze.
- **Zmiana biegu działa od razu, jak w Rouvy.** Aplikacja wysyła przełożenie do trenażera tym samym protokołem, którego używają Zwift i Rouvy (natywne wirtualne biegi KICKR CORE 2 z Zwift Cog), a opór zmienia sam trenażer.
- Biegów jest 24, z takimi samymi przełożeniami jak w Zwift: od 0,75 do 5,49, bieg 12 = 2,40. Na płaskiej trasie w Hamburgu przy ~90 obr/min będziesz jechać głównie na biegach 17–22. Przełożenie widać pod numerem biegu.
- Gdyby trenażer nie przyjmował natywnych biegów, aplikacja sama przejdzie na tryb awaryjny „przez nachylenie FTMS” i pokaże to w komunikacie. Tryb możesz też wybrać ręcznie: *Ustawienia → Zmiana biegów*.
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
7. Agrafka przy Deichtorplatz (~87,5 km, zwolnienie do 18 km/h), meta pętli przy Glockengießerwall.

Wysokości w pliku GPX są zaokrąglone do pełnych metrów, więc profil to średnia z pliku i modelu terenu EU-DEM 25 m, wygładzona. Wychodzi około **218 m przewyższenia na pętlę (436 m łącznie)**, nachylenia od −4,7% do +5,2%. Dla porównania Rouvy podaje 212 m dla pierwszej pętli, a BestBikeSplit 544 m na całą trasę. Aplikacja publikuje tylko profil wysokości i miejsca hamowania, bez współrzędnych trasy.

Na pętli jest **25 ostrych zakrętów**, wykrytych z kształtu oficjalnego śladu, głównie w mieście. Bezpieczna prędkość wynika z kąta zakrętu: najszerszy łuk na jezdni szerokości 5 m przy przyspieszeniu bocznym 4 m/s². Zakręt 90° to ~30 km/h, 115° ~24 km/h, agrafka 18 km/h. Przed zakrętem aplikacja hamuje (~3 m/s²), a za nim trzeba się rozpędzić jak na prawdziwym rowerze. Przy równej mocy (180–260 W) kosztuje to łącznie 3,5–4,5 minuty na obu pętlach. Mniej, jeśli po zakręcie mocniej przyspieszasz, jak w wyścigu.

Gdy organizator wyda nowszą wersję GPX, wczytaj ją w *Ustawienia → Trasa → Wczytaj*. Plik musi mieć wysokości. Jeśli zawiera obie pętle, aplikacja sama je rozpozna.

## Ustawienia

- **Masa ciała i roweru z wyposażeniem** (rower, bidony, kask, buty; domyślnie 11 kg): wpływają na prędkość, rozpędzanie i opór na podjazdach.
- **Pozycja**: czasowa (CdA 0,25), szosowa w dolnym chwycie (0,30) albo na klamkach (0,36).
- **Realizm podjazdów**: 100% = jak w rzeczywistości. Zmniejsz, jeśli podjazdy są wyraźnie za ciężkie.
- **Zmiana biegów**: „W trenażerze” (domyślnie, działa od razu) albo „Przez nachylenie FTMS” (awaryjnie).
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

**Sterowanie oporem: natywne biegi** (`js/ble/zwiftHub.js`). KICKR CORE 2 z Zwift Cog ma wbudowane wirtualne biegi, obsługiwane przez protokół Zwift (usługa Bluetooth 0xFC82). Zwift i Rouvy sterują nim tak samo. Format jest znany z projektów open source (qdomyos-zwift, SHIFTR, Kickr-Virtual-Shifting):

- uzgodnienie „RideOn”,
- przełożenie ×10000 i masy (PhysicalParam),
- nachylenie ×100, Cw ×10000 i Crr ×100000 (SimulationParam).

Opór przelicza trenażer, więc zmiana biegu działa od razu. Testy sprawdzają polecenia bajt po bajcie z zapisem tego, co wysyła Zwift.

**Tryb awaryjny: symulacja FTMS** (`js/sim/trainerControl.js`). Używany, gdy trenażer nie obsługuje natywnych biegów. Trenażer dostaje nachylenie i współczynnik oporu powietrza, a wirtualny bieg zmienia te wartości tak, żeby przy danej kadencji moc była taka jak na prawdziwym rowerze w tym biegu:

- współczynnik powietrza ×k³,
- nachylenie ×k,
- gdzie k = przełożenie wirtualne / fizyczne.

Prędkość na ekranie zawsze liczy model fizyczny na podstawie zmierzonej mocy.

**Diagnostyka:** *Ustawienia → Diagnostyka* pokazuje, który tryb działa i jakie przełożenie potwierdził trenażer. Jeśli podjazdy są wyraźnie za ciężkie lub za lekkie, zmień „Realizm podjazdów” albo zgłoś to z dziennikiem.
