# Trenażer – IRONMAN Hamburg

Darmowy symulator jazdy po trasie rowerowej **IRONMAN Hamburg** dla trenażera **Wahoo KICKR CORE 2** (wersja Zwift Cog & Click), manetek **Zwift Click v2** i pulsometru **Garmin**. Działa w przeglądarce na iPhonie (darmowa aplikacja Bluefy), bez instalowania czegokolwiek z App Store poza nią i bez żadnych opłat. Oprócz Hamburga pojedziesz po **dowolnej trasie z pliku GPX lub TCX** – aplikacja sama ją rozpozna i przygotuje pod trenażer. Zamiast trasy możesz wybrać jeden z **18 treningów mocy pod IRONMAN** (wydolność, prędkość, siła, test FTP) – wtedy trenażer sam trzyma zadaną moc.

## Co pokazuje ekran

- **Nachylenie terenu** w kolorze: zielony = płasko, żółty/pomarańczowy/czerwony = podjazd, niebieski = zjazd. Pod spodem informacja o najbliższym podjeździe.
- **Profil najbliższych 3 km** z nachyleniem co 500 m oraz **profil całej trasy** z Twoją pozycją.
- Prędkość (z modelu fizycznego), moc (średnia z 3 s), tętno, kadencja, bieg z przełożeniem, dystans i dystans do mety, czas jazdy, prognoza czasu na mecie.
- **Zakręty**: przed ostrymi zakrętami i agrafką prędkość spada jak na prawdziwej trasie. Pod prędkością pojawia się napis „zakręt za 120 m · max 28 km/h”, a na wykresie najbliższych kilometrów żółta przerywana linia z tą prędkością.
- **Średnie**: moc, prędkość, tętno oraz NP (moc znormalizowana). Po każdej pętli pokazuje międzyczas.
- Po mecie podsumowanie z międzyczasami pętli. Ustawienia → „Poprzednie jazdy i treningi” pokazuje historię.

**Pauza i koniec jazdy:** przycisk **Pauza** otwiera okno z dwoma przyciskami: **Wznów** albo **Zakończ i pokaż podsumowanie**. Po „Zakończ” od razu pojawia się podsumowanie (czas, moc, NP, tętno, kadencja, praca, a w treningu mocy także IF, TSS i tabela interwałów). Nie trzeba niczego szukać w ustawieniach. Wznowienie po pauzie: „Wznów” w oknie albo duży przycisk na dole.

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

- **KICKR Bridge (manetki przez trenażer) – sprawdzone 1 grudnia 2026, nie działa.** Trenażer z manetkami połączonymi przez KICKR Bridge nie przekazał aplikacji żadnego naciśnięcia, a ustawić tego w Zwift bez subskrypcji się nie dało. Test usunięto z aplikacji. Zostaje prawa manetka: „+” i „B”. Manetek nie paruj z trenażerem: wtedy trzyma je trenażer i aplikacja ich nie widzi.

## Gdy coś się rozłącza

- Krótkie przerwy aplikacja wznawia sama, zwykle w 1–2 s. Tętno zostaje wtedy na ekranie do 15 s.
- **Połączenie „zawieszone”:** czasem iPhone nie zgłasza zerwania połączenia, a polecenia do trenażera przestają dochodzić (w dzienniku „błąd zapisu (2)”) i opór się nie zmienia. Gdy zapisy nie przechodzą od 3 s, aplikacja sama rozłącza i łączy trenażer od nowa (najwyżej raz na minutę).
- W ustawieniach przy urządzeniu widać liczbę przerw w połączeniu, a w *Diagnostyce* dokładny czas każdej przerwy i powrotu. Dziennik zapisuje się w telefonie razem z kilkoma poprzednimi otwarciami aplikacji (ok. 700 ostatnich wpisów), więc widać też wcześniejsze jazdy. Przy problemie użyj „Kopiuj dziennik” i wklej go Claude'owi.
- Gdy Bluefy przy wyborze urządzenia zgłasza sam kod błędu (np. „2”), to zwykle chwilowy problem Bluetooth w iPhonie (bywa, gdy urządzenie trzyma inne połączenie). Spróbuj ponownie za chwilę, a jeśli nie pomaga, wyłącz i włącz Bluetooth albo zamknij i otwórz Bluefy.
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

## Treningi mocy (ERG)

Domyślnie aplikacja jedzie trasę IRONMAN Hamburg. Zamiast niej możesz wybrać trening mocy: *☰ → Trening mocy – zamiast trasy → Wybierz* (albo dotknij nazwy trasy na górnym pasku). Powrót do trasy: „Jedź tą trasą” przy trasie. Wybór zmienisz, gdy nie trwa jazda. Wybrany trening obowiązuje do zamknięcia aplikacji – po ponownym otwarciu znów jest trasa (niedokończony trening można wznowić jak jazdę).

- **Trenażer sam trzyma zadaną moc** (tryb ERG): nie zmieniasz biegów, tylko kręcisz z kadencją z opisu odcinka. Przy odcinkach z kadencją (np. siłowych 55–65 obr./min) zakres widać przy kadencji, a wartość spoza niego świeci na żółto.
- **Moce liczone od FTP** (*☰ → FTP – moc progowa*). Nie znasz FTP – zrób **Test FTP – rampa**: co minutę +6% FTP aż do odmowy, FTP = 75% najlepszej minuty, zapis jednym przyciskiem w podsumowaniu. Domyślnie 200 W.
- **Przyciski −/+ (i manetki) zmieniają intensywność o 2%** (50–130%) zamiast biegów – np. gdy interwał jest za ciężki. W teście FTP nie działają.
- **Na ekranie:** cel w W (kolor strefy), moc 3 s i średnia odcinka, nazwa odcinka i czas do jego końca (10 s przed mocnym odcinkiem zapowiedź), intensywność i FTP, czas do końca treningu, TSS, wykres najbliższych 11 minut i całego treningu.
- **Bezpiecznie:** po starcie i pauzie moc rośnie łagodnie przez 6 s. Gdy kadencja spadnie poniżej 40 na 3 s (zmęczenie, postój), aplikacja zmniejsza opór o połowę, aż znów rozkręcisz nogi. Na pauzie trenażer przechodzi na płaską jazdę.
- **Sprawdzenie, czy trenażer trzyma moc:** na początku treningu aplikacja porównuje moc z celem. Działa – w ustawieniach „działa”. Nie trzyma – przechodzi na ERG przez FTMS, a gdy i to nie działa – na tryb ręczny (cel na ekranie, moc dobierasz biegami). Sposób możesz też wybrać sam: *☰ → Sterowanie mocą*.
- **Podsumowanie** po treningu: czas, moc, NP, IF, TSS, tętno, kadencja, praca i tabela interwałów (cel i wykonanie, tętno, kadencja).
- Zegarek Garmin nagrywa trening jak zwykle (moc, kadencja, tętno z trenażera i pulsometru). Dystans w treningu mocy jest wirtualny (płaska droga).

**Treningi** (w nawiasie długość i TSS przy pełnym wykonaniu):

- *Wydolność:*
  - Baza tlenowa Z2 – 60 min (TSS 43),
  - Długa jazda Z2 – 2 h z wstawkami tempa i przypomnieniem o jedzeniu (TSS 92),
  - Tempo IRONMAN 3×20 min na 78% FTP (1:33 h, TSS 82),
  - Symulacja IRONMAN – 3 h, 72 → 78% FTP, jedzenie co 20 min (TSS 158),
  - Sweet spot 2×20 min (1:05 h, TSS 72),
  - Sweet spot 3×15 min (1:10 h, TSS 79).
- *Prędkość:*
  - Próg 4×10 min (1:15 h, TSS 93),
  - Over-under 3×9 min (1 h, TSS 72),
  - VO2max 5×4 min (59 min, TSS 80),
  - VO2max 30/30 – 3 serie (57 min, TSS 62),
  - Szybkie nogi – kadencja 105–115 (53 min, TSS 33).
- *Siła:*
  - Tempo 3×15 min na 60 obr./min (1:10 h, TSS 64),
  - Podjazdy 5×6 min na 55 obr./min (1:06 h, TSS 63),
  - Siła maksymalna 8×1 min (52 min, TSS 51),
  - Siła i rytm 4×(5+5 min) – ta sama moc na niskiej i wysokiej kadencji (1:06 h, TSS 66).
- *Test i regeneracja:*
  - Test FTP – rampa (~22 min),
  - Regeneracja 40 min (TSS 17),
  - Aktywacja przed startem – 35 min (TSS 28).

## Ustawienia

- **Masa ciała i roweru z wyposażeniem** (rower, bidony, kask, buty; domyślnie 11 kg): wpływają na prędkość, rozpędzanie i opór na podjazdach.
- **Pozycja**: czasowa (CdA 0,25), szosowa w dolnym chwycie (0,30) albo na klamkach (0,36).
- **Realizm podjazdów**: 100% = jak w rzeczywistości. Zmniejsz, jeśli podjazdy są wyraźnie za ciężkie.
- **Zmiana biegów**: „W trenażerze” (domyślnie, działa od razu) albo „Przez nachylenie FTMS” (awaryjnie).
- **FTP** i **Sterowanie mocą** (treningi mocy): opis wyżej.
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
    - `workouts.js`: treningi mocy (definicje, nazwy odcinków, IF/TSS, przebieg, test FTP),
    - `erg.js`: tryb ERG – łagodny start, ochrona przed „spiralą”, sprawdzenie, czy trenażer trzyma moc,
  - `js/routeLibrary.js`: lista tras (wbudowany Hamburg + trasy z plików w localStorage),
  - `js/ui/`: wykresy profilu i treningu, formatowanie,
  - `route/hamburg.json`: profil wysokości jednej pętli (co 25 m) i liczba pętli.
- `tools/`: budowanie profilu trasy i lokalny serwer. Oficjalny plik GPX leży w `tools/source/`, poza repozytorium.
- `test/`: testy jednostkowe.

**Sterowanie oporem: natywne biegi** (`js/ble/zwiftHub.js`). KICKR CORE 2 z Zwift Cog ma wbudowane wirtualne biegi, obsługiwane przez protokół Zwift (usługa Bluetooth 0xFC82). Zwift i Rouvy sterują nim tak samo. Format jest znany z projektów open source (qdomyos-zwift, SHIFTR, Kickr-Virtual-Shifting):

- uzgodnienie „RideOn”,
- przełożenie ×10000 i masy (PhysicalParam),
- nachylenie ×100, Cw ×10000 i Crr ×100000 (SimulationParam),
- stała moc w watach (PowerTarget, pole 3) – tryb ERG w treningach mocy; zapasowo „Set Target Power” (0x05) z FTMS.

Opór przelicza trenażer, więc zmiana biegu działa od razu. Testy sprawdzają polecenia bajt po bajcie z zapisem tego, co wysyła Zwift.

**Tryb awaryjny: symulacja FTMS** (`js/sim/trainerControl.js`). Używany, gdy trenażer nie obsługuje natywnych biegów. Trenażer dostaje nachylenie i współczynnik oporu powietrza, a wirtualny bieg zmienia te wartości tak, żeby przy danej kadencji moc była taka jak na prawdziwym rowerze w tym biegu:

- współczynnik powietrza ×k³,
- nachylenie ×k,
- gdzie k = przełożenie wirtualne / fizyczne.

Prędkość na ekranie zawsze liczy model fizyczny na podstawie zmierzonej mocy.

**Diagnostyka:** *Ustawienia → Diagnostyka* pokazuje, który tryb działa i jakie przełożenie potwierdził trenażer. Jeśli podjazdy są wyraźnie za ciężkie lub za lekkie, zmień „Realizm podjazdów” albo zgłoś to z dziennikiem.
