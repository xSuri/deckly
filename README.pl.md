<div align="center">

<img src="public/icons/icon.svg" width="96" alt="Logo Deckly">

# Deckly

**Panel sterowania komputerem, który działa w przeglądarce telefonu albo tabletu w Twojej sieci domowej.**
Uruchamiasz programy i terminale, sterujesz muzyką i głośnością, widzisz stan komputera oraz sesje Claude Code i Codexa.
Bez chmury, bez konta, bez budowania.

[![Licencja: MIT](https://img.shields.io/badge/licencja-MIT-22d3ee)](LICENSE)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-a78bfa)
![Linux](https://img.shields.io/badge/Linux-X11%20%7C%20Wayland-a78bfa)
![macOS, wersja próbna](https://img.shields.io/badge/macOS-wersja_pr%C3%B3bna-a78bfa)
![Node.js 20.11+](https://img.shields.io/badge/Node.js-20.11%2B-34d399)
[![Wesprzyj @xSuri](https://img.shields.io/badge/Wesprzyj-%40xSuri-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

[Instalacja](#instalacja) · [Windows](#windows) · [Linux](#linux) · [macOS](#macos-wersja-próbna) · [Plany](#plany) · [English](README.md)

<a href="https://xsuri.cclabs.pl/images/projects/deckly/film.mp4"><img src="docs/media/film.webp" alt="Sceny z filmu o Deckly: kafelki, muzyka, sesje Claude, panel na telefonie i na komputerze" width="100%"></a>

[Obejrzyj cały film z dźwiękiem (41 s)](https://xsuri.cclabs.pl/images/projects/deckly/film.mp4)

</div>

Serwer działa na Twoim komputerze i wykonuje akcje, a panel otwierasz na dowolnym urządzeniu w tym samym Wi-Fi.
Deckly powstał dla wygody pracy programisty: kafelki z terminalem, serwerami na portach, projektami z VS Code
i sesjami Claude Code albo Codexa stoją obok muzyki, głośności i skrótów.

Deckly mówi po **polsku**, **angielsku** i **niemiecku**. Bierze język systemu, a zmienisz go w Ustawienia > Panel.

<div align="center">
<img src="docs/media/tour-desktop.webp" alt="Deckly na komputerze: kafelki, widżety, zmiana stron i odtwarzacz" width="100%">
<img src="docs/media/phones.webp" alt="Deckly na telefonie: strona główna, muzyka, odtwarzacz i okno Claude" width="100%">
</div>

## Windows, Linux i macOS

Deckly powstał na Windows i tam potrafi najwięcej. Linux działa z X11 i Waylandem. **macOS to wersja próbna**: powstała bez
Maca pod ręką, więc coś może nie działać. [Zgłoś](https://github.com/xSuri/deckly/issues), co się psuje.

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Programy, pliki, strony, terminal, skrypty | tak | tak | tak |
| Muzyka i okładki | tak | tak (odtwarzacze z MPRIS i przeglądarki) | Spotify i Apple Music |
| Głośność, wyjście dźwięku, mikrofon | tak | tak (PipeWire, PulseAudio) | tak, wyjście z `switchaudio-osx` |
| Głośność osobno dla programu | tak | tak | nie |
| Skróty, pisanie, touchpad | tak | tak (`xdotool`, a na Waylandzie `ydotool`) | tak, po zgodzie w Dostępności |
| Strona podążająca za programem | tak | X11, Sway, Hyprland | tak |
| Monitor komputera | tak | tak | tak |
| Serwery, projekty VS Code, Claude Code, Codex | tak | tak | tak |
| Ikona obok zegara, wskaźniki na pasku, wentylatory, paski dźwięku | tak | nie | nie |

Panel pokazuje tylko to, co działa na Twoim komputerze. **Ustawienia > Komputer** mówią, czego brakuje, i dają jedno polecenie,
które to zainstaluje. Na Waylandzie przełączanie na okno działa w Sway i Hyprland. GNOME i KDE pokazują tam Deckly tylko
okna starszych programów z X11.

Skróty, pisanie i touchpad na Waylandzie wymagają `ydotool` w wersji 1.0 lub nowszej i działającej usługi `ydotoold`. Ubuntu 24.04
i Debian 13 instalują wersję 0.1.8, która jest za stara. Debian ma nowszą w backports.

## Instalacja

Wybierz swój system. Każda instrukcja prowadzi przez instalację, aktualizację i usunięcie Deckly.

**[Windows](#windows)** · **[Linux](#linux)** · **[macOS](#macos-wersja-próbna)** · **[Z kodu źródłowego](#z-kodu-źródłowego)**

Gdy Deckly już działa, przejdź do [Połącz telefon](#połącz-telefon).

### Windows

Dla Windows 10 i 11. Bez uprawnień administratora, Node.js jest w środku.

1. Pobierz **`Deckly-<wersja>-setup.exe`** z [najnowszego wydania](https://github.com/xSuri/deckly/releases/latest) i uruchom.
   Instaluje się tylko dla Twojego konta Windows.
2. Windows SmartScreen może napisać, że ochronił komputer, bo instalator nie ma jeszcze podpisu cyfrowego. Wybierz
   **Więcej informacji**, potem **Uruchom mimo to**. Wszystko w instalatorze jest zbudowane z tego repozytorium.
3. Deckly startuje jako ikona obok zegara i otwiera panel.
4. Gdy Windows zapyta o dostęp w zaporze, kliknij **Zezwól** dla sieci prywatnych. Inaczej telefon się nie połączy.

**Start razem z Windows:** przełącznik jest w menu ikony i w Ustawienia > Urządzenia (tam także skrót na pulpicie).

**Aktualizacja:** Deckly robi ją sam. Co 6 godzin sprawdza [wydania na GitHubie](https://github.com/xSuri/deckly/releases),
a od razu po kliknięciu *Sprawdź aktualizacje* w menu ikony. Przyjmuje tylko wydania podpisane kluczem projektu, uruchamia nową
wersję na próbę i wraca do poprzedniej, jeśli nowa nie wstanie.

**Usunięcie:** Ustawienia Windows > Aplikacje > Deckly. Strony, ustawienia i dziennik zostają w `%LOCALAPPDATA%\Deckly`,
dopóki nie usuniesz tego folderu.

<details>
<summary><b>Opcjonalnie: temperatury, karta graficzna i wentylatory</b></summary>

- Parametry karty graficznej działają z kartami NVIDIA.
- Temperaturę procesora Windows podaje tylko programom z uprawnieniami administratora, więc Deckly czyta ją z
  [HWiNFO](https://www.hwinfo.com/) (wersja darmowa wystarczy): w oknie czujników **Configure Sensors**, karta **HWiNFO Gadget**,
  zaznacz **Enable reporting to Gadget**, potem odczyt **CPU (Tctl/Tdie)** (Intel: **CPU Package**) i **Report value in Gadget**.
  W trybie administratora działa także bez HWiNFO.
- Wentylatory wymagają sterownika [PawnIO](https://pawnio.eu) i trybu administratora z Ustawienia > Komputer. Windows pyta wtedy
  raz o zgodę (UAC) i jeszcze raz, gdy nowa wersja przyniesie nowego pomocnika.

Dziennik: `%LOCALAPPDATA%\Deckly\logs\app.log`.

</details>

<details>
<summary><b>Ręczne usunięcie trybu administratora</b></summary>

Odinstalowanie Deckly usuwa też zadanie trybu administratora, jego pomocnika z `%ProgramFiles%\Deckly` i klucz w rejestrze. Przy
włączonym potwierdzaniu na komputerze najpierw pojawi się jedno pytanie. Gdyby coś zostało, usuń to w PowerShellu uruchomionym
jako administrator:

```powershell
schtasks /Delete /TN "Deckly (tryb administratora)" /F
Remove-Item "$env:ProgramFiles\Deckly" -Recurse -Force
Remove-Item "HKLM:\SOFTWARE\Deckly" -Recurse -ErrorAction SilentlyContinue
```

</details>

### Linux

Dla x64, arm64 i armv7 z glibc 2.28 lub nowszym (Ubuntu 20.04, Debian 11, Fedora, Arch i nowsze), na X11 albo Waylandzie.

1. Uruchom to w terminalu na zwykłym koncie, bez `sudo`:

   ```bash
   curl -fsSL https://github.com/xSuri/deckly/releases/latest/download/install.sh | sh
   ```

   [Skrypt](installer/install.sh) pobiera Deckly i jego własny Node.js, sprawdza oba i zapisuje je w Twoim folderze domowym.
   Nic nie trafia do folderów systemu. Potem otwiera się panel.
2. Otwórz w panelu **Ustawienia > Komputer**. Zobaczysz małe programy, których Deckly używa do skrótów, okien, dźwięku i schowka,
   oraz jedno polecenie, które doinstaluje brakujące. Na Ubuntu z X11 to zwykle:

   ```bash
   sudo apt install xdotool wmctrl xclip pulseaudio-utils
   ```

3. Jeśli masz włączoną zaporę, wpuść swoją sieć domową:

   ```bash
   sudo ufw allow from 192.168.0.0/16 to any port 7788 proto tcp
   ```

**Start razem z komputerem:** `deckly autostart on`

**Aktualizacja:** `deckly update`. Przyjmuje tylko wydania podpisane kluczem projektu i wraca do poprzedniej wersji, jeśli nowa
nie wystartuje.

**Usunięcie:** `deckly uninstall`. Strony i ustawienia zostają w `~/.local/share/deckly`, dopóki nie usuniesz tego folderu.

<details>
<summary><b>Wszystkie polecenia i sposób działania</b></summary>

```bash
deckly                 # otwórz panel
deckly status          # czy działa i jaki adres wpisać na telefonie
deckly pin             # ustaw pierwszy PIN, bez niego telefon się nie połączy
deckly restart         # włącz od nowa
deckly stop            # zamknij
deckly logs            # co się ostatnio działo
deckly help            # cała reszta
```

Deckly działa jako usługa systemd Twojego konta. Bez systemd jest zwykłym programem w tle. Jeśli terminal nie zna polecenia
`deckly`, dodaj `~/.local/bin` do `PATH`.

Alpine i inne systemy z musl potrzebują własnego Node.js 20.11 lub nowszego. Skrypt sam go znajdzie.

</details>

### macOS (wersja próbna)

Dla macOS 11 lub nowszego, Apple silicon i Intel. **Ta wersja powstała bez Maca pod ręką**, więc coś może nie działać. Daj wtedy
znać w [zgłoszeniach](https://github.com/xSuri/deckly/issues).

1. Otwórz Terminal i uruchom to bez `sudo`:

   ```bash
   curl -fsSL https://github.com/xSuri/deckly/releases/latest/download/install.sh | sh
   ```

   [Skrypt](installer/install.sh) pobiera Deckly i jego własny Node.js, sprawdza oba i zapisuje je w Twoim folderze domowym.
   Potem otwiera się panel.
2. Skróty, pisanie i touchpad wymagają Twojej zgody: **Ustawienia systemowe > Prywatność i ochrona > Dostępność**. Szukaj tam
   pozycji `node`.
3. macOS raz zapyta, czy Deckly może sterować Spotify albo Muzyką. Zgódź się, żeby widzieć utwór i okładkę w panelu.
4. Żeby przełączać wyjście dźwięku z panelu, doinstaluj jeszcze jeden program: `brew install switchaudio-osx`

**Start razem z Makiem:** `deckly autostart on`

**Aktualizacja:** `deckly update`. Przyjmuje tylko wydania podpisane kluczem projektu i wraca do poprzedniej wersji, jeśli nowa
nie wystartuje.

**Usunięcie:** `deckly uninstall`. Strony i ustawienia zostają w `~/Library/Application Support/Deckly`, dopóki nie usuniesz
tego folderu.

Polecenia są takie same jak na Linuksie, pokaże je `deckly help`. Deckly działa jako agent launchd Twojego konta.

### Połącz telefon

1. W panelu na komputerze kliknij logo w rogu i ustaw **PIN**. Dopóki go nie ma, Deckly działa tylko na samym komputerze
   i nie wpuszcza innych urządzeń.
2. Zeskanuj kod QR telefonem i wpisz PIN. Telefon musi być w tym samym Wi-Fi.
3. Dodaj stronę do ekranu początkowego, wtedy otwiera się jak aplikacja.

Na samym komputerze panel jest pod adresem `http://localhost:7788`. Pierwsze uruchomienie prowadzi kreator, a po nim krótki
samouczek.

### Z kodu źródłowego

Dla Windows, Linuksa i macOS z **Node.js 20.11** lub nowszym.

```bash
git clone https://github.com/xSuri/deckly.git
cd deckly
npm install
npm start
```

- **Windows:** `npm install` buduje też `Deckly.exe` i małych pomocników kompilatorem C#, który jest w każdym Windows
  (.NET Framework 4.8), oraz pobiera biblioteki WebView2 z NuGet (przypięta wersja i skrót SHA-512, sprawdzany podpis Microsoftu).
  Dwuklik na `Deckly.exe` uruchamia aplikację z ikoną obok zegara.
- **Linux i macOS:** `node bin/deckly.js` daje te same polecenia co `deckly`.
- **Aktualizacja:** `git pull` i `npm install`. Serwer uruchomi się ponownie, gdy nie trwa żadna akcja ani minutnik, a otwarte
  panele odświeżą się, kiedy nic w nich nie robisz. Nowy kod z błędem nie zastąpi działającego. Wyłączenie: zmienna `DECK_WATCH=0`.
  Po zmianach w `launcher/` uruchom `npm run build:app`.
- **Usunięcie:** wyłącz start razem z komputerem, zamknij Deckly i usuń folder. W Windows z włączonym trybem administratora użyj
  najpierw *Ustawienia > Komputer > Usuń z komputera*. Na Linuksie i Macu uruchom najpierw `node bin/deckly.js uninstall`.

<details>
<summary><b>Własne podpisane wydania</b></summary>

```bash
npm run release -- keygen   # raz: klucz do podpisywania wydań (poza projektem, zrób jego kopię!)
npm run release -- --node   # w Windows: paczki dla Windows, Linuksa i macOS, podpis i instalator (Inno Setup 6) w dist/
```

Instalator wgrywa Deckly do `%LOCALAPPDATA%\Programs\Deckly`, a ustawienia trzyma w `%LOCALAPPDATA%\Deckly`.
Kopia z własnym kluczem potrzebuje własnego kanału: `update.channel` w `app.json` (i `CHANNEL` w `installer/install.sh`)
wskazuje miejsce ze wszystkimi plikami z `dist/channel` (adres https, w Windows także folder).

</details>

## Jako aplikacja w Windows

Dwuklik na **`Deckly.exe`** (albo skrót "Deckly" na pulpicie lub w menu Start, włączasz go w Ustawienia > Urządzenia)
uruchamia Deckly jak zwykłą aplikację:

- ikona w zasobniku obok zegara; kliknięcie otwiera panel we własnym oknie (WebView2, czyli silnik Edge wbudowany
  w Windows; pasek tytułu w kolorach panelu, krzyżyk tylko chowa okno),
- menu ikony: Otwórz panel, Połącz telefon, Kopiuj adres, przełączniki paska zadań, Uruchamiaj z Windows,
  Tryb administratora, Wentylatory, Szybkie akcje, Wesprzyj Deckly, Uruchom ponownie, Zamknij Deckly,
- na pasku zadań: prawy klik na oknie daje listę skoków (panel, telefon, monitor, szybkie akcje), a podgląd okna ma
  przyciski Poprzedni, Odtwórz / Pauza i Następny,
- obok zegara wiersze **CPU** i **GPU**: wykres, obciążenie i temperatura; najechanie myszą otwiera okienko ze
  szczegółami (kliknięcie kafelka odwraca go na szczegóły, kółko myszy pokazuje ostatnią godzinę). Do 4 parametrów,
  wykres, animacja i kolory w Ustawienia > Komputer,
- osobne wskaźniki **Claude** albo **Codexa** (limit i liczniki sesji) z własnym okienkiem; gdy masz włączone oba, **podwójne
  kliknięcie** albo 5 sekund z myszą na wskaźniku przełącza między nimi,
- druga kopia nie startuje, tylko pokazuje okno pierwszej; po awarii Deckly wstaje sam.

<div align="center">
<img src="docs/media/taskbar-flyouts.webp" alt="Okienka nad paskiem zadań: komputer i limity Claude Code" width="78%">
<img src="docs/media/tray-menu.png" alt="Menu ikony" width="20%">
</div>

## Funkcje

### Przyciski i strony
- **Kreator przycisku krok po kroku:** typ akcji, szczegóły, wygląd (ikona, kolor, rozmiar od 1x1 do 6x6).
  Przycisk przetestujesz przed zapisem.
- **Tryb edycji (E):** przeciąganie kafelków na dowolne pole (mysz i dotyk), zamiana miejscami, zmiana rozmiaru
  za róg albo Shift + strzałki, usuwanie z cofnięciem.
- **Aplikacje z komputera:** lista zainstalowanych programów z ich prawdziwymi ikonami, dodawane jednym kliknięciem.
- **Strony:** dowolna liczba, z ikonami; na telefonie dok i przesuwanie palcem, od 1000 px panel boczny.
  Strona może podążać za programem na wierzchu komputera.

### Typy akcji
- **Uruchom:** program, plik, folder albo stronę (`notepad.exe`, `https://youtube.com`, `spotify:`); także zamykanie programu.
- **Terminal:** PowerShell, pwsh albo cmd (na Linuksie i Macu bash, zsh, fish) w wybranym folderze, z poleceniem wpisanym
  albo uruchomionym, w Windows także jako administrator.
- **Multimedia, Głośność, Dźwięk:** odtwarzanie, głośność systemu i aplikacji, wyjście, mikrofon.
- **Skrót klawiszowy** i **Wpisz tekst** (trafiają do aktywnego okna).
- **System:** blokada, wygaszenie ekranu, uśpienie, restart, wyłączenie, kosz, pamięć DNS, plany zasilania.
- **Preset:** kilka kroków jednym dotknięciem (np. "Skupienie" wycisza Discord i Slack i pauzuje muzykę);
  drugie dotknięcie wraca do stanu sprzed presetu.
- **Minutnik** (także "Pytaj o czas"), **Smarthome** (Smart Life / Tuya, Home Assistant), **Usługa** (np. PostgreSQL),
  **Wentylatory**, **Przejdź do strony**.
- **Potwierdzenie** przed wykonaniem akcji niebezpiecznych.

### Widżety
Każdy widżet sam dobiera układ do rozmiaru kafelka.
- **Teraz odtwarzane:** okładka, kolory z okładki, przewijanie, wybór źródła; okładka otwiera **odtwarzacz na pełnym
  ekranie** z paskami dźwięku.
- **Głośność**, **Mikser**, **Zegar**, **Komputer**, **Minutnik**.
- **Serwery:** programy deweloperskie nasłuchujące na portach, nazwane po projekcie; otwórz w przeglądarce albo zatrzymaj.
- **Projekty:** ostatnie foldery z VS Code z gałęzią i liczbą zmian; otwórz w VS Code, terminalu, Claude Code albo Eksploratorze.
- **Claude:** sesje Claude Code na komputerze (czeka na Ciebie, pracuje, zadania w tle, gotowe), limity 5 godzin
  i tygodnia, tokeny z podziałem na modele i miejsca.
- **Codex (ChatGPT):** to samo dla Codexa od OpenAI, po włączeniu w oknie Claude i Codexa.

### Monitor komputera
Na żywo (wątki procesora, pamięć, karta graficzna, dyski, sieć, ostatnia godzina), procesy, podzespoły (bez numerów
seryjnych) i wentylatory.

<div align="center">
<img src="docs/media/monitor-live.webp" alt="Monitor komputera" width="100%">
</div>

### Wentylatory (tryb administratora, tylko Windows)
Profile BIOS, Cichy, Zrównoważony, Pełne obroty, Własna krzywa albo obroty ręcznie dla każdego złącza.
- Pierwsze włączenie pokazuje okno Windows (UAC). Pomocnik zapisuje się w `Program Files` i w Harmonogramie zadań,
  więc potem tryb włącza się sam, bez pytania. Uprawnienia ma tylko mały pomocnik (`admin/deck-admin.exe`),
  nigdy panel ani telefon.
- Bezpieczeństwo: minimum obrotów, złącze pompy zostaje przy BIOS, przy 85°C procesora albo 87°C karty pełne obroty,
  a po wyłączeniu trybu, zamknięciu Deckly albo braku temperatury wentylatory wracają do BIOS.
- Potrzebny jest sterownik **PawnIO** (https://pawnio.eu, `PawnIO_setup.exe -install -silent`).

### Smarthome (Smart Life / Tuya)
Lampki, taśmy LED i gniazdka z aplikacji **Smart Life** jako przyciski, bez Home Assistanta. Instrukcja krok po kroku
jest w Ustawienia > Smarthome: darmowy projekt chmurowy na [platform.tuya.com](https://platform.tuya.com/), połączenie
konta aplikacji kodem QR, potem **Access ID** i **Access Secret** w panelu. Klucze zostają tylko na komputerze
(`config.smarthome.json`).

Masz **Home Assistanta**? Podaj w tym samym miejscu jego adres i token dostępu z profilu.

### Telefon
- Panel dodasz do ekranu początkowego (iPhone, iPad, Android) jak aplikację.
- **Powiadomienia na telefon** (Ustawienia > Powiadomienia): Deckly ma własny bezpieczny adres w sieci domowej
  z certyfikatem, któremu ufa tylko Twój telefon; powiadomienia przychodzą przez usługę Apple albo Google,
  bez otwierania portu do internetu.
- **Widżet na ekranie blokady iPhone'a** (Scriptable) z limitami Claude.
- Touchpad i klawiatura, wspólny schowek, pasek pracy (Claude i komputer) nad stroną.

### Wygoda
- **Paleta poleceń (Ctrl + K albo /)**, "> polecenie" otwiera terminal z wpisanym poleceniem.
- **Automatyzacje:** o godzinie, po starcie komputera, gdy na wierzchu jest wybrany program, po bezczynności
  albo gdy jest za gorąco. Działają na komputerze, panel nie musi być otwarty.
- **Historia** akcji, motyw ciemny, jasny albo systemowy, akcenty, ograniczenie animacji, kopia zapasowa configu.

<div align="center">
<img src="docs/media/arrange.webp" alt="Tryb edycji: przeciąganie kafelka" width="100%">
</div>

### Coś nie działa?

Otwórz Ustawienia, Informacje, **Kopiuj diagnostykę**. Dostaniesz wersję, system i ostatnie błędy z dziennika, bez PIN-u, adresów,
nazwy użytkownika i folderów. Przeczytaj, a potem wklej do [nowego zgłoszenia](https://github.com/xSuri/deckly/issues/new/choose).

## Bezpieczeństwo

- **Tylko sieć lokalna.** Nie wystawiaj portu 7788 (ani 7789) do internetu.
- **Bez PIN-u tylko komputer.** Dopóki nie ma PIN-u, panel odpowiada tylko komputerowi, na którym działa, i tylko na nim
  ustawisz pierwszy PIN.
- **PIN** zapisany jako skrót z solą, porównanie stałoczasowe, blokada po błędnych próbach. Osobny **PIN gościa**
  uruchamia tylko przyciski z wybranych stron.
- Kontrola nagłówków Host i Origin (bez CSRF i DNS rebinding), limity żądań, walidacja każdej akcji i całego configu
  na serwerze. Panel nie wysyła ścieżek ani nazw procesów: serwer bierze je z własnych list.
- Serwer nigdy nie działa jako administrator; rzeczy wymagające uprawnień robi mały pomocnik z zamkniętą listą poleceń.
- **Bez telemetrii.** Wychodzą tylko połączenia, które sam włączysz: smarthome, powiadomienia, GitHub, monitor stron, kalendarze, limity z konta Claude
  i sprawdzanie aktualizacji w wersji z instalatora (na Linuksie i Macu tylko po `deckly update`).

Znalazłeś lukę w bezpieczeństwie? Zgłoś ją prywatnie, zobacz [SECURITY.md](SECURITY.md).

## Claude Code

Deckly czyta to, co Claude Code i tak trzyma na komputerze:

- **Sesje** z `claude agents --json`, tylko gdy zmienią się pliki sesji.
- **Limity** z linii stanu, którą Deckly ustawi jednym kliknięciem na komputerze (z kopią `settings.json`,
  nigdy w miejsce cudzej linii stanu).
- **Tokeny** z lokalnych transkryptów: tylko identyfikatory, nazwy modeli, liczby tokenów i czasy.
  Treści rozmów Deckly nie czyta, nie zapisuje i nigdzie nie wysyła.
- **Limity z konta (opcjonalnie, domyślnie wyłączone).** Przełącznik w oknie Claude: Deckly użyje logowania
  Claude Code z tego komputera, żeby odczytać plan i limity z `api.anthropic.com/api/oauth/usage`, najwyżej co 5 minut,
  tylko do odczytu. To nieopisany publicznie adres i może przestać działać. Token nie wychodzi poza moduł serwera.
  Na Macu Claude Code trzyma logowanie w Pęku kluczy, którego Deckly nie rusza, więc ta opcja działa w Windows i na Linuksie.

## Codex (ChatGPT)

Domyślnie wyłączony. Włączysz go w panelu (paleta poleceń > Codex) albo w Ustawienia > Komputer. Działa z Codexem w terminalu,
w aplikacji i w edytorze, bo wszystkie zapisują sesje w `~/.codex`.

- **Sesje, limity i tokeny** pochodzą z plików sesji na komputerze. Deckly bierze nazwę i folder sesji, jej stan, nazwy modeli,
  liczby tokenów, limity i czasy. Treści rozmów nie zapisuje i nigdzie nie wysyła.
- **Bez logowania i bez zapytań.** Deckly nie otwiera Twojego logowania do ChatGPT i nie pyta żadnego serwera. Limity są takie, jak
  Codex zapisał je ostatnio, więc praca na innym komputerze będzie widoczna po następnej wiadomości do Codexa na tym.
- **Wyłączenie** kończy odczyt i usuwa to, co Deckly policzył.

Deckly to niezależny projekt, niezwiązany z Anthropic, OpenAI ani z Elgato Stream Deck.

## Skróty klawiszowe

| Klawisz | Działanie |
| --- | --- |
| Ctrl + K albo / | Paleta poleceń |
| E | Tryb edycji |
| Shift + strzałki | Rozmiar zaznaczonego kafelka (w trybie edycji) |
| Alt + strzałki | Przesuń kafelek o jedno pole (w trybie edycji) |
| N | Nowy przycisk |
| P | Odtwarzacz na pełnym ekranie |
| F | Pełny ekran |
| ? | Ustawienia, zakładka Informacje |
| Esc | Zamknij okno |

W odtwarzaczu: Spacja albo K odtwórz / pauza, strzałki w lewo i w prawo przewijają o 10 s (z Shift: poprzedni
i następny utwór), strzałki w górę i w dół zmieniają głośność, M wycisza, S losowo, R powtarzanie.

## Konfiguracja

Konfiguracja zapisuje się w `config.json` w folderze projektu (wersja zainstalowana: `%LOCALAPPDATA%\Deckly`, na Linuksie `~/.local/share/deckly`, na Macu
`~/Library/Application Support/Deckly`),
poprzednia wersja trafia do `config.bak.json`. Gdy plik się uszkodzi, Deckly sam wczyta tę kopię i da znać w powiadomieniach. Chcesz zacząć od zera: usuń `config.json` i uruchom Deckly ponownie.

- Port: `settings.port` w `config.json` albo zmienna `PORT`.
- Inny plik konfiguracji: zmienna `DECK_CONFIG` (np. do testów, razem z innym `PORT`).
- Klucze smarthome: `config.smarthome.json` obok konfiguracji.
- Panel otwierany przez nazwę hosta zamiast IP: dopisz ją do `settings.allowedHosts`.

## Testy

```bash
npm test
```

Chcesz pomóc? Zobacz [CONTRIBUTING.md](CONTRIBUTING.md). Licencje cudzych składników: [THIRD-PARTY.md](THIRD-PARTY.md).

## Uwagi

- "Uśpij" może hibernować, jeśli hibernacja jest włączona (`powercfg /h off` jako administrator ją wyłącza).
- "Nie wygaszaj ekranu" działa przez HTTPS albo na localhost (wymóg przeglądarek). Na iPadzie jako stałym panelu
  ustaw Autoblokadę na "Nigdy".
- Temperatura, pobór mocy i pamięć karty graficznej: karty NVIDIA (`nvidia-smi`).

## Plany

- Więcej języków. [CONTRIBUTING.md](CONTRIBUTING.md#languages) (po angielsku) mówi, jak dodać swój.
- macOS bez dopisku "wersja próbna", gdy sprawdzi się na prawdziwych Macach.
- Ikona obok zegara i paski dźwięku na Linuksie i macOS.
- Dodatki instalowane osobno, opisane niżej.

### Dodatki

Nie każdy potrzebuje wszystkiego. Sam Deckly ma zostać mały, a resztę dołożysz po kawałku: instalujesz dodatek, włączasz go albo
wyłączasz (także tylko na jednym telefonie czy tablecie), usuwasz.

**Pierwszy jest GitHub.** Włączysz go w Ustawienia > Dodatki albo w jego widżecie: Twoje PR-y, wyniki testów i zmiany, które czekają
na Twoje sprawdzenie, z powiadomieniem, gdy testy się skończą. Tylko czyta, przez [GitHub CLI](https://cli.github.com), w którym jesteś
zalogowany, więc Deckly nie widzi hasła ani tokenu. Na razie jest częścią Deckly. Osobna instalacja to następny krok:

1. **Najpierw przełączniki.** To, co dziś jest wbudowane, ale nie dla każdego, dostanie przełącznik w Ustawienia > Dodatki: Claude
   Code, Codex, smarthome, serwery, projekty, ekran spoczynku.
2. **Mniejsza paczka.** Wentylatory i paski dźwięku w Windows będą do pobrania osobno.
3. **Dodatki od każdego.** Dodatek może przynieść widżet, typ przycisku, polecenie albo całą stronę. Taki, który uruchamia coś na
   komputerze, musi wypisać, co chce robić, a zgodę daje człowiek przy tym komputerze.
4. **Galeria w panelu**, w której znajdziesz, zainstalujesz, zaktualizujesz i usuniesz dodatki. Każdy plik jest sprawdzany, zanim
   się uruchomi.

Pomysły na start:

| | |
| --- | --- |
| **Programowanie** | Docker (kontenery, dzienniki, start i stop), kolejni agenci obok Claude Code i Codexa, modele lokalne w Ollama i pamięć, którą zajmują |
| **Dzień pracy** | Kalendarz (następne spotkanie i przycisk dołączenia), minutnik skupienia z podsumowaniem tygodnia, mikrofon i kamera w Discordzie, Teams i Zoomie |
| **Dom** | Home Assistant, Philips Hue bez chmury, pogoda, budzenie innych komputerów w sieci |
| **Multimedia** | Spotify (playlisty, polubione, kolejka), OBS (sceny, nagrywanie, mikrofon) |
| **Wygląd** | Motywy, zestawy ikon, gotowe strony |

Brakuje Twojego pomysłu albo któryś chcesz jako pierwszy? [Napisz zgłoszenie](https://github.com/xSuri/deckly/issues).

## Wsparcie

Deckly jest darmowy i otwarty (licencja [MIT](LICENSE)), a każda funkcja zostaje dla wszystkich. Jeśli oszczędza Ci czas
albo po prostu umila pracę przy biurku, możesz wesprzeć jego rozwój na GitHubie:

[![Wesprzyj @xSuri](https://img.shields.io/badge/Wesprzyj-%40xSuri-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/xSuri)

Serce znajdziesz też w aplikacji: w górnym pasku panelu, w Ustawienia > Wesprzyj i w menu ikony.
