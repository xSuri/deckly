using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace AppHost
{
    static class Lang
    {
        static readonly string[] Codes = { "pl", "en", "de" };
        static string code = OfSystem();
        static string file;

        public static string Code { get { return code; } }

        static string OfSystem()
        {
            var two = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return Codes.Contains(two) ? two : "en";
        }

        public static void Init(string dataDir)
        {
            file = Path.Combine(dataDir, "language.txt");
            try
            {
                if (!File.Exists(file) || new FileInfo(file).Length > 16) return;
                var saved = File.ReadAllText(file, Encoding.ASCII).Trim();
                if (Codes.Contains(saved)) code = saved;
            }
            catch { }
        }

        public static void Choose(string next)
        {
            if (!Codes.Contains(next)) return;
            code = next;
            try { if (file != null && (!File.Exists(file) || File.ReadAllText(file, Encoding.ASCII).Trim() != next)) File.WriteAllText(file, next, Encoding.ASCII); }
            catch { }
        }

        public static string T(string text, params object[] vals)
        {
            string[] found;
            if (code != "pl" && Texts.TryGetValue(text, out found)) text = found[code == "de" ? 1 : 0];
            for (var i = 0; i < vals.Length; i++) text = text.Replace("{" + i + "}", Convert.ToString(vals[i], CultureInfo.InvariantCulture));
            return text;
        }

        static readonly Dictionary<string, string[]> Texts = new Dictionary<string, string[]>
        {
            { "Zamknij {0}", new[] { "Close {0}", "{0} beenden" } },
            { "app.json: pole \"id\" może mieć tylko litery, cyfry, kropki i kreski (do 40 znaków).", new[] { "app.json: the \"id\" field may only contain letters, digits, dots and hyphens (up to 40 characters).", "app.json: Das Feld \"id\" darf nur Buchstaben, Ziffern, Punkte und Bindestriche enthalten (höchstens 40 Zeichen)." } },
            { "current.json: brak poprawnej wersji.", new[] { "current.json: no valid version.", "current.json: keine gültige Version." } },
            { "Obok programu nie ma pliku app.json (aplikacja w folderze) ani current.json (instalacja).", new[] { "There is no app.json (app in a folder) or current.json (installation) next to the program.", "Neben dem Programm fehlt app.json (App im Ordner) oder current.json (Installation)." } },
            { "Nieprawidłowa wersja", new[] { "Invalid version", "Ungültige Version" } },
            { "Wersja {0} należy do innej aplikacji.", new[] { "Version {0} belongs to another app.", "Version {0} gehört zu einer anderen App." } },
            { "Nie znaleziono programu {0}. Zainstaluj Node.js albo użyj wersji z wbudowanym Node.", new[] { "{0} was not found. Install Node.js or use the version with built-in Node.", "{0} wurde nicht gefunden. Installiere Node.js oder nimm die Version mit eingebautem Node." } },
            { "Nie udało się uruchomić aplikacji.", new[] { "The app could not be started.", "Die App konnte nicht gestartet werden." } },
            { "{0}: uruchamiam", new[] { "{0}: starting", "{0}: wird gestartet" } },
            { "{0}: uruchamiam ponownie", new[] { "{0}: restarting", "{0}: wird neu gestartet" } },
            { "Aplikacja zamknęła się chwilę po starcie.", new[] { "The app closed right after starting.", "Die App hat sich kurz nach dem Start beendet." } },
            { "Start się nie udał.", new[] { "Starting failed.", "Der Start ist fehlgeschlagen." } },
            { "Aplikacja kilka razy zamknęła się nieoczekiwanie.", new[] { "The app closed unexpectedly several times.", "Die App hat sich mehrmals unerwartet beendet." } },
            { "{0} nie działa", new[] { "{0} is not running", "{0} läuft nicht" } },
            { "Kliknij ikonę, aby spróbować ponownie.", new[] { "Click the icon to try again.", "Klicke auf das Symbol, um es erneut zu versuchen." } },
            { "Spróbuję też sam po zapisaniu poprawki w plikach.", new[] { "It also tries again by itself after you save a fix in the files.", "Nach dem Speichern einer Korrektur in den Dateien startet die App auch von selbst." } },
            { "Nie działa. Szczegóły są w dzienniku", new[] { "Not running. Details are in the log", "Läuft nicht. Details stehen im Protokoll" } },
            { "Spróbuj ponownie", new[] { "Try again", "Erneut versuchen" } },
            { "Pokaż dziennik", new[] { "Show log", "Protokoll anzeigen" } },
            { "Zamykam…", new[] { "Closing…", "Wird beendet…" } },
            { "Uruchamiam…", new[] { "Starting…", "Wird gestartet…" } },
            { "Sprawdzam aktualizacje…", new[] { "Checking for updates…", "Suche nach Updates…" } },
            { "Sprawdź aktualizacje", new[] { "Check for updates", "Nach Updates suchen" } },
            { "Uruchom ponownie", new[] { "Restart", "Neu starten" } },
            { "Działa", new[] { "Running", "Läuft" } },
            { "Aplikacja nie odpowiedziała w ciągu {0} s.", new[] { "The app did not respond within {0} s.", "Die App hat nicht innerhalb von {0} s geantwortet." } },
            { "Nie udało się sprawdzić aktualizacji.", new[] { "Could not check for updates.", "Die Suche nach Updates ist fehlgeschlagen." } },
            { "Pobrano wersję {0}. Zainstalujesz ją przyciskiem w panelu albo zrobi to następne uruchomienie.", new[] { "Version {0} is downloaded. Install it with the button in the panel, or the next start does it.", "Version {0} ist heruntergeladen. Installiere sie mit der Taste im Panel, sonst macht es der nächste Start." } },
            { "Zaktualizowano do wersji {0}.", new[] { "Updated to version {0}.", "Auf Version {0} aktualisiert." } },
            { "Nowa wersja {0} nie uruchomiła się. Przywrócono wersję {1}.", new[] { "The new version {0} did not start. Version {1} is back.", "Die neue Version {0} ist nicht gestartet. Version {1} ist wieder aktiv." } },
            { "1 godz.", new[] { "1 h", "1 Std." } },
            { "Pokaż {0}", new[] { "Show {0}", "{0} anzeigen" } },
            { "Kliknij, aby wrócić", new[] { "Click to go back", "Klicken, um zurückzugehen" } },
            { "Kliknij, aby zobaczyć szczegóły", new[] { "Click to see details", "Klicken für Details" } },
            { "Podpis wydania jest uszkodzony.", new[] { "The release signature is damaged.", "Die Signatur der Veröffentlichung ist beschädigt." } },
            { "Podpis wydania się nie zgadza, więc go nie instaluję.", new[] { "The release signature does not match, so it will not be installed.", "Die Signatur der Veröffentlichung stimmt nicht, sie wird nicht installiert." } },
            { "Wydanie należy do innej aplikacji.", new[] { "The release belongs to another app.", "Die Veröffentlichung gehört zu einer anderen App." } },
            { "Opis wydania jest niepoprawny.", new[] { "The release description is invalid.", "Die Beschreibung der Veröffentlichung ist ungültig." } },
            { "Masz najnowszą wersję ({0}).", new[] { "You have the latest version ({0}).", "Du hast die neueste Version ({0})." } },
            { "Wersja {0} wcześniej się nie uruchomiła, więc ją pomijam.", new[] { "Version {0} did not start before, so it is skipped.", "Version {0} ist schon einmal nicht gestartet und wird übersprungen." } },
            { "Pobrany plik jest uszkodzony.", new[] { "The downloaded file is damaged.", "Die heruntergeladene Datei ist beschädigt." } },
            { "Paczka należy do innej aplikacji.", new[] { "The package belongs to another app.", "Das Paket gehört zu einer anderen App." } },
            { "Kanał aktualizacji musi być adresem https albo folderem.", new[] { "The update channel must be an https address or a folder.", "Der Update-Kanal muss eine https-Adresse oder ein Ordner sein." } },
            { "Plik {0} jest za duży.", new[] { "The file {0} is too large.", "Die Datei {0} ist zu groß." } },
            { "Pobrany plik jest większy, niż podaje opis wydania.", new[] { "The downloaded file is larger than the release description says.", "Die heruntergeladene Datei ist größer, als die Beschreibung angibt." } },
            { "Paczka zawiera niedozwoloną ścieżkę.", new[] { "The package contains a path that is not allowed.", "Das Paket enthält einen nicht erlaubten Pfad." } },
            { "Brak połączenia z kanałem aktualizacji.", new[] { "No connection to the update channel.", "Keine Verbindung zum Update-Kanal." } },
            { "W kanale aktualizacji nie ma opisu wydania.", new[] { "The update channel has no release description.", "Im Update-Kanal fehlt die Beschreibung der Veröffentlichung." } },
            { "Coś poszło nie tak, szczegóły są w dzienniku.", new[] { "Something went wrong, details are in the log.", "Etwas ist schiefgelaufen, Details stehen im Protokoll." } },
        };
    }
}
