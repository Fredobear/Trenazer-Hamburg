# Trenażer – IRONMAN Hamburg

Darmowy symulator jazdy po trasie rowerowej **IRONMAN Hamburg** dla trenażera **Wahoo KICKR CORE 2** (wersja Zwift Cog & Click), manetek **Zwift Click v2** i pulsometru **Garmin**. Działa w przeglądarce na iPhonie (darmowa aplikacja Bluefy), bez instalowania czegokolwiek z App Store poza nią i bez żadnych opłat. Oprócz Hamburga pojedziesz po **dowolnej trasie z pliku GPX lub TCX** – aplikacja sama ją rozpozna i przygotuje pod trenażer.

## Co pokazuje ekran

- **Nachylenie terenu** w kolorze: zielony = płasko, żółty/pomarańczowy/czerwony = podjazd, niebieski = zjazd. Pod spodem informacja o najbliższym podjeździe.
- **Profil najbliższych 3 km** z nachyleniem co 500 m oraz **profil całej trasy** z Twoją pozycją.
- Prędkość (z modelu fizycznego), moc (średnia z 3 s), tętno, kadencja, bieg z przełożeniem, dystans i dystans do mety, czas jazdy, prognoza czasu na mecie.
- **Zakręty**: przed ostrymi zakrętami i agrafką prędkość spada jak na prawdziwej trasie. Pod prędkością pojawia się napis „zakręt za 120 m · max 28 km/h”, a na wykresie najbliższych kilometrów żółta przerywana linia z tą prędkością.
- **Średnie**: moc, prędkość, tętno oraz NP (moc znormalizowana). Po każdej pętli pokazuje międzyczas.
- Po mecie podsumowanie z międzyczasami pętli. Ustawienia → „Poprzednie jazdy” pokazuje historię.

## Jak jeździć (iPhone)

1. Zainstaluj darmową aplikację **Bluefy – Web BLE Browser** z App Store. Safari nie obsługuje Bluetooth na stronach, Bluefy tak.
2. Otwórz w Bluefy adres aplikacji: https://fredobear.github.io/Trenazer-Hamburg/
   - **Bez paska przeglądarki:** w Bluefy dotknij ☰ w prawym dolnym rogu i wybierz pełny ekran.
   - **Ikona na ekranie początkowym**, otwierająca trenażer od razu w Bluefy jak zwykłą aplikację: w aplikacji *☰ → Jak aplikacja* jest link do skopiowania i instrukcja. W skrócie:
     - w aplikacji **Skróty** utwórz skrót z czynnością „Otwórz adresy URL” i adresem `bluefy://open?url=https://fredobear.github.io/Trenazer-Hamburg/`,
     - dodaj go do ekranu początkowego,
     - ikonę aplikacji znajdziesz pod `…/Trenazer-Hamburg/icons/icon-512.png`.
3. Na czas jazdy ustaw w iPhonie *Ustawienia → Ekran i jasność → Autoblokada → Nigdy* i podłącz ładowarkę.
4. Zamknij Zwift i aplikację Wahoo. Trenażerem może sterować tylko jedna aplikacja naraz.
5. Połącz sprzęt:
   - „Trenażer” → wybierz KICKR. Po chwili pojawi się komunikat „natywne biegi – zmiana biegu działa od razu”,
   - „Tętno” → wybierz pulsometr Garmina. Może być jednocześnie połączony z zegarkiem (przez ANT+) i z aplikacją (przez Bluetooth),
   - „Manetki” → połącz obie, jedną po drugiej: naciśnij przycisk na manetce, żeby się obudziła, i wybierz „Zwift Click” (nie trenażer). Potem to samo z drugą. W ustawieniach są dwie osobne pozycje, a aplikacja sama rozpozna, która jest lewa, a która prawa. **Prawa sama wystarczy do jazdy:** „+” = cięższy bieg, „B” = lżejszy.
6. Na zegarku Garmina uruchom aktywność **Rower stacjonarny / Jazda wirtualna**. Pulsometr i KICKR paruj z zegarkiem. To zegarek zapisuje trening dla Garmina. Nie włączaj na zegarku sterowania trenażerem (ustawianie oporu, mocy, trasy), bo wtedy zegarek przejmie opór i biegi z aplikacji przestaną działać.
7. Naciśnij **Start** w aplikacji. Po mecie zapisz aktywność na zegarku. Trafi do Garmin Connect (liczy się do Training Status) i automatycznie na Stravę.

W Garminie i na Stravie zgadzają się moc, tętno, kadencja i czas. **Dystans i prędkość zegarek bierze z trenażera**, a nie z aplikacji. Trenażer liczy prędkość własnym modelem oporu, który był lżejszy od fizyki aplikacji. W godzinnej jeździe przy 157 W zegarek zapisał 39,1 km (38,9 km/h), a aplikacja 31,7 km.

**Ta sama prędkość w zegarku** (*Ustawienia → Ta sama prędkość w zegarku Garmin*, domyślnie włączone):
- Trenażer z natywnymi biegami liczy prędkość z kadencji i przełożenia, a opór z własnego modelu.
- Aplikacja wysyła mu przełożenie przemnożone przez współczynnik i tak samo przeliczone opory: nachylenie i toczenie dzieli przez ten współczynnik, a opór powietrza przez jego sześcian.
- Opór na korbie przy każdej kadencji zostaje dokładnie taki sam. Jazda, biegi i to, co czujesz w nogach, się nie zmieniają.
- Zmienia się tylko prędkość, którą trenażer podaje zegarkowi: staje się prędkością z aplikacji, razem z podjazdami, zjazdami i zwalnianiem przed zakrętami. Ślad zakrętów jest trochę wygładzony.
- Najpierw aplikacja sprawdza przy pierwszych zmianach biegów, czy trenażer naprawdę liczy prędkość z przełożenia. Wystarczą 3 zmiany, a wynik zapamiętuje.
- Jeśli trenażer liczy prędkość inaczej, aplikacja niczego nie zmienia i pokazuje to w ustawieniach.
- W podsumowaniu jazdy jest dystans „Zegarek Garmin”, więc od razu widać, czy się zgadza z zegarkiem i z aplikacją.

Wgranie trasy na zegarek tego nie załatwi. Zegarek prowadzący trasę przejmuje sterowanie trenażerem, a z Zwift Cog jest tylko jedno fizyczne przełożenie. Do tego zegarek i tak bierze prędkość z trenażera.

Przewyższenia zegarek nie zapisze. Trening w pomieszczeniu nie ma wysokości, a dodać ją mogą tylko aplikacje partnerskie Garmina (Zwift, Rouvy). Pełny profil i podjazdy są w aplikacji.

> Dlaczego zegarek? Garmin wlicza do Training Status tylko treningi z własnych urządzeń i z kilku partnerów (Zwift, Rouvy, TrainerRoad itd.). Prywatna aplikacja nie może wysłać tam treningu tak, żeby się liczył. Zegarek nagrywający równolegle rozwiązuje to za darmo, a połączenie Garmin → Strava przenosi trening na Stravę.

## Biegi

- **„+”** na prawej manetce = cięższy bieg, **„B”** na prawej i **„−”** na lewej = lżejszy. Przytrzymanie przycisku zmienia kilka biegów. Przyciski −/+ na ekranie działają zawsze.
- **Zmiana biegu działa od razu, jak w Rouvy.** Aplikacja wysyła przełożenie do trenażera tym samym protokołem, którego używają Zwift i Rouvy (natywne wirtualne biegi KICKR CORE 2 z Zwift Cog), a opór zmienia sam trenażer.
- Biegów jest 24, z takimi samymi przełożeniami jak w Zwift: od 0,75 do 5,49, bieg 12 = 2,40. Na płaskiej trasie w Hamburgu przy ~90 obr/min będziesz jechać głównie na biegach 17–22. Przełożenie widać pod numerem biegu.
- Gdyby trenażer nie przyjmował natywnych biegów, aplikacja sama przejdzie na tryb awaryjny „przez nachylenie FTMS” i pokaże to w komunikacie. Tryb możesz też wybrać ręcznie: *Ustawienia → Zmiana biegów*.
- **Nie aktualizuj firmware manetek** w aplikacji Zwift. Nowsze wersje mogą zablokować współpracę z innymi aplikacjami.
- **Obie manetki naraz:** łączysz je osobno. Lewa przekazuje też naciśnięcia prawej, więc to samo naciśnięcie przychodzi dwa razy. Aplikacja liczy je raz.
- **Lewa** bez odblokowania w aplikacji Zwift po ok. minucie przestaje wysyłać przyciski, choć zostaje połączona. Aplikacja **nigdy jej nie rozłącza ani nie restartuje**.
  - Wcześniejsza wersja restartowała ją co minutę. 1 grudnia 2026 po jednym z restartów lewa już nie wróciła i nie dało się zrzucić biegu.
  - Manetka przyjmuje tylko jedno połączenie, więc gdy jest odłączona, może ją przejąć inne urządzenie, np. trenażer z funkcją KICKR Bridge.
  - Zablokowana lewa ma żółtą kropkę, a u góry pojawia się pasek: lżejszy bieg zmieniasz wtedy **„B” na prawej**.
- **Odblokowanie lewej na ok. dobę** (czasem dłużej):
  1. Otwórz pełną aplikację Zwift (nie Companion).
  2. Połącz trenażer i obie manetki **bezpośrednio**, nie przez trenażer (bez ikony trenażera przy manetce).
  3. Zostaw je połączone przez 3 minuty.
  4. Zamknij Zwift całkowicie i dopiero wtedy otwórz trenażer w Bluefy.
- Rouvy obsługuje Click v2 oficjalnie (z odblokowaniem Zwift), dlatego tam lewa działa bez tego kroku.
- **Prawa** zasypia po minucie bez naciśnięć. Aplikacja podtrzymuje ją krótkim sygnałem co 3 s. Jeśli mimo to zaśnie, aplikacja przejdzie na odnawianie połączenia co 50 s bez naciśnięć. Gdyby po odnowieniu prawa nie wróciła w 8 s, aplikacja więcej jej w tej jeździe nie rozłącza i od razu o tym informuje.
- **Gdy manetka nie działa** (rozłączona dłużej niż 5 s albo zablokowana), u góry ekranu pojawia się pasek z instrukcją, co nacisnąć, i przyciskiem „Połącz”. Przyciski −/+ na ekranie działają zawsze.

### Test: obie manetki przez trenażer (KICKR Bridge)

Od firmware ze stycznia 2026 KICKR CORE 2 może sam trzymać połączenie z manetkami Click v2 („KICKR Bridge”, ustawiane w Zwift). Jeśli trenażer przekazuje ich przyciski dalej, aplikacja mogłaby je odbierać przez trenażer. Wtedy obie manetki działałyby bez codziennego odblokowania. Formatu nikt nie opisał, więc w aplikacji jest test (*Ustawienia → Diagnostyka → Test: obie manetki przez trenażer*):

1. W pełnej aplikacji Zwift połącz trenażer, a manetki **przez trenażer**: przy manetce ma być ikona trenażera, a firmware KICKR musi być aktualny. Sprawdź, że zmieniają biegi, i zamknij Zwift całkowicie.
2. W aplikacji połącz tylko trenażer, bez manetek. Nie pedałuj, trzymaj manetki w dłoniach.
3. Naciśnij „Rozpocznij” i rób to, co pokazuje aplikacja: po kolei „−”, „+”, „B” i strzałki. Test trwa ok. 45 s.
4. Aplikacja pokaże wynik: przekazuje / przysyła coś nieznanego / nic. Skopiuj dziennik („Kopiuj dziennik”) i wyślij go Claude'owi.

Po teście, przed zwykłą jazdą, połącz manetki w Zwift z powrotem bezpośrednio (bez ikony trenażera). Inaczej trzyma je trenażer i aplikacja ich nie zobaczy.

## Gdy coś się rozłącza

- Krótkie przerwy aplikacja wznawia sama, zwykle w 1–2 s. Tętno zostaje wtedy na ekranie do 15 s.
- W ustawieniach przy urządzeniu widać liczbę przerw w połączeniu, a w *Diagnostyce* dokładny czas każdej przerwy i powrotu. Dziennik zapisuje się w telefonie, więc po zamknięciu i ponownym otwarciu aplikacji widać też poprzednią jazdę. Przy problemie użyj „Kopiuj dziennik” i wklej go Claude'owi.
- Pulsometr może mieć ograniczoną liczbę połączeń Bluetooth. Jeśli zegarek łączy się z nim przez Bluetooth, może zabierać połączenie telefonowi. Lepiej, żeby zegarek używał ANT+: w ustawieniach czujników zegarka sprawdź typ połączenia pulsometru.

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

Na trening możesz ustawić **jedną pętlę** (88,5 km) albo więcej: *Ustawienia → Trasa*, przyciski −/+ przy trasie. Gdy organizator wyda nowszą wersję GPX, wczytaj ją jak każdą inną trasę (opis niżej).

## Inne trasy (GPX)

**Skąd wziąć plik:** z serwisu, w którym masz trasę (Garmin Connect, Strava, Komoot, RideWithGPS – zwykle opcja „Eksportuj GPX” / „Pobierz GPX”) albo ze strony organizatora zawodów. Pasuje plik GPX ze śladem (`trk`) albo trasą (`rte`), plik TCX (kurs lub zapis jazdy z Garmina) i zapis Twojej jazdy z zegarka. Plików FIT, KML i spakowanych aplikacja nie czyta, ale powie, co zrobić.

**Jak wczytać na iPhonie:**
1. Zapisz plik w aplikacji Pliki, np. pobierz go w Safari (trafi do „Pobrane”).
2. W trenażerze: *☰ → Trasa → Wczytaj plik* i wybierz plik z Plików.
3. Sprawdź podgląd i naciśnij **Zapisz i jedź**.

**Co aplikacja rozpoznaje i ustawia sama:**
- **Nazwę** z pliku (można ją zmienić w podglądzie).
- **Rodzaj trasy:** pętla, kilka pętli zapisanych w pliku, tam i z powrotem albo z punktu A do B. Pętlę możesz przejechać kilka razy, trasę z A do B raz.
- **Porządek w śladzie:** odrzuca błędne punkty i powtórzenia, a w zapisie jazdy postoje, na których GPS „pływa” w miejscu i dokładałby fałszywe metry i zakręty.
- **Wysokości:** z pliku – uzupełnia braki, usuwa błędy i wygładza profil, żeby opór na trenażerze zmieniał się płynnie. Gdy pliku brakuje wysokości (albo wszystkie są równe), jednym przyciskiem pobierze je z darmowej mapy terenu (Open-Meteo, model Copernicus DEM 90 m). Wysyłane są tylko współrzędne trasy.
- **Błędy map terenu:** most nad doliną (mapa pokazuje dno) i tunel (mapa pokazuje zbocze) są usuwane, jeśli ich ściany są nierealnie strome. Prawdziwe doliny i pagórki zostają.
- **Nachylenie** jak w rzeczywistości, do 20%. Bardziej strome odcinki są ograniczone, a podgląd o tym ostrzega. Lżejsze podjazdy ustawisz suwakiem „Realizm podjazdów”.
- **Zakręty i nawroty**, przed którymi trzeba zwolnić. Działa to tak samo jak w Hamburgu, a agrafki w górach wymagają zwolnienia do ~16–18 km/h.
- **Podjazdy:** liczba, a w podglądzie trzy największe z długością i średnim nachyleniem.

Wczytane trasy są na liście w *Ustawienia → Trasa*: wybór („Jedź tą trasą”), liczba pętli i usuwanie (dwa naciśnięcia). Trasy zapisują się w pamięci Bluefy na telefonie, a nie na serwerze. Ponowne wczytanie trasy o tej samej nazwie i długości aktualizuje zapisaną. Trasę zmienisz, gdy nie trwa jazda, czyli po „Zakończ” albo „Wyzeruj”. Zmiana nie rozłącza trenażera, pulsometru ani manetki.

Wysokości pobrane z mapy terenu: model Copernicus DEM GLO-90 (program Copernicus UE) udostępniany przez [Open-Meteo.com](https://open-meteo.com/) na licencji CC BY 4.0.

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
    - `routeFile.js`: odczyt GPX/TCX (bez bibliotek),
    - `routeImport.js`: rozpoznanie trasy, wysokości z Open-Meteo, budowa profilu,
    - `routeMath.js`: geometria, pętle, czyszczenie wysokości, zakręty, podjazdy,
    - `garminSpeed.js`: ta sama prędkość w zegarku co w aplikacji – przeliczenie przełożenia bez zmiany oporu,
    - `bridgeTest.js`: test KICKR Bridge – nagranie wiadomości trenażera i szukanie w nich przycisków manetek,
  - `js/routeLibrary.js`: lista tras (wbudowany Hamburg + trasy z plików w localStorage),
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
