using System;
using System.Collections.Generic;
using System.Globalization;

namespace DeckAdmin
{
    static class Say
    {
        static volatile string code = OfSystem();

        static string OfSystem()
        {
            string two = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return two == "pl" || two == "de" ? two : "en";
        }

        public static void Use(string next)
        {
            if (next == "pl" || next == "en" || next == "de") code = next;
        }

        public static string T(string text, params object[] vals)
        {
            string[] found;
            string now = code;
            if (now != "pl" && Texts.TryGetValue(text, out found)) text = found[now == "de" ? 1 : 0];
            for (int i = 0; i < vals.Length; i++) text = text.Replace("{" + i + "}", Convert.ToString(vals[i], CultureInfo.InvariantCulture));
            return text;
        }

        static readonly Dictionary<string, string[]> Texts = new Dictionary<string, string[]>
        {
            { "kopiowanie plików", new[] { "copying files", "Dateien kopieren" } },
            { "rejestracja zadania", new[] { "creating the task", "Aufgabe anlegen" } },
            { "Nie udało się zapisać zadania w harmonogramie Windows", new[] { "The task could not be saved in Windows Task Scheduler", "Die Aufgabe konnte nicht in der Windows-Aufgabenplanung gespeichert werden" } },
            { "Tryb administratora będzie się włączał bez pytania", new[] { "Administrator mode will turn on without asking", "Der Administratormodus schaltet sich künftig ohne Nachfrage ein" } },
            { "Nie udało się przygotować trybu administratora ({0}): {1}", new[] { "Administrator mode could not be prepared ({0}): {1}", "Der Administratormodus konnte nicht vorbereitet werden ({0}): {1}" } },
            { "Usunąć tryb administratora?", new[] { "Remove administrator mode?", "Administratormodus entfernen?" } },
            { "Deckly prosi o usunięcie trybu administratora z tego komputera: zadania w Harmonogramie Windows i pomocnika z Program Files.", new[] { "Deckly asks to remove administrator mode from this computer: the task in Windows Task Scheduler and the helper in Program Files.", "Deckly möchte den Administratormodus von diesem Computer entfernen: die Aufgabe in der Windows-Aufgabenplanung und das Hilfsprogramm in Program Files." } },
            { "Zezwól, jeśli to Ty odinstalowujesz Deckly albo wyłączasz ten tryb na stałe.", new[] { "Allow this if you are uninstalling Deckly or turning this mode off for good.", "Lass das zu, wenn du Deckly gerade deinstallierst oder diesen Modus dauerhaft ausschaltest." } },
            { "Deckly: pomocnik administratora (wentylatory, czujniki, usługi). Deckly uruchamia go sam, bez okna UAC, gdy włączony jest tryb administratora.", new[] { "Deckly: administrator helper (fans, sensors, services). Deckly starts it by itself, without a UAC window, while administrator mode is on.", "Deckly: Administrator-Hilfsprogramm (Lüfter, Sensoren, Dienste). Deckly startet es selbst, ohne UAC-Fenster, solange der Administratormodus eingeschaltet ist." } },
            { "Deckly, tryb administratora", new[] { "Deckly, administrator mode", "Deckly, Administratormodus" } },
            { "Nie zezwalaj", new[] { "Don't allow", "Nicht zulassen" } },
            { "Zezwól", new[] { "Allow", "Zulassen" } },
            { "Jeśli nic nie wybierzesz, za {0} s okno odmówi samo.", new[] { "If you choose nothing, this window declines by itself in {0} s.", "Ohne Auswahl lehnt dieses Fenster in {0} s von selbst ab." } },
            { "Pomocnik nie ma uprawnień administratora", new[] { "The helper has no administrator rights", "Das Hilfsprogramm hat keine Administratorrechte" } },
            { "Deckly nie odpowiada, wentylatory wracają do ustawień BIOS", new[] { "Deckly does not respond, the fans go back to the BIOS settings", "Deckly antwortet nicht, die Lüfter kehren zu den BIOS-Einstellungen zurück" } },
            { "Błąd pomocnika: {0}", new[] { "Helper error: {0}", "Fehler im Hilfsprogramm: {0}" } },
            { "Odrzucono krzywą wentylatorów: od 2 do 6 punktów, 20-95°C, 0-100%", new[] { "Fan curve rejected: 2 to 6 points, 20-95°C, 0-100%", "Lüfterkurve abgelehnt: 2 bis 6 Punkte, 20-95°C, 0-100%" } },
            { "Gotowy: {0}, {1}, wentylatory: {2}, temperatura: {3}, karta: {4}", new[] { "Ready: {0}, {1}, fans: {2}, temperature: {3}, graphics card: {4}", "Bereit: {0}, {1}, Lüfter: {2}, Temperatur: {3}, Grafikkarte: {4}" } },
            { "płyta bez nazwy", new[] { "unnamed motherboard", "Mainboard ohne Namen" } },
            { "brak układu wentylatorów", new[] { "no fan controller", "kein Lüfterchip" } },
            { "brak", new[] { "none", "keine" } },
            { "bez własnego odczytu", new[] { "no own reading", "ohne eigenen Messwert" } },
            { "usługi czekają na potwierdzenie na komputerze", new[] { "services wait for confirmation on the computer", "Dienste warten auf die Bestätigung am Computer" } },
            { "Karta bez własnego odczytu temperatury: {0}", new[] { "No own temperature reading of the graphics card: {0}", "Kein eigener Temperaturwert der Grafikkarte: {0}" } },
            { "Odczyt karty przestał działać: {0}", new[] { "The graphics card reading stopped working: {0}", "Der Messwert der Grafikkarte fällt aus: {0}" } },
            { "Bezpiecznik: procesor {0}°C, pełne obroty", new[] { "Safety: processor {0}°C, full speed", "Schutz: Prozessor {0}°C, volle Drehzahl" } },
            { "Bezpiecznik: karta {0}°C, pełne obroty", new[] { "Safety: graphics card {0}°C, full speed", "Schutz: Grafikkarte {0}°C, volle Drehzahl" } },
            { "Brak odczytu temperatury procesora, wentylatory wracają do ustawień BIOS", new[] { "No processor temperature reading, the fans go back to the BIOS settings", "Kein Messwert der Prozessortemperatur, die Lüfter kehren zu den BIOS-Einstellungen zurück" } },
            { "Brak odczytu temperatury procesora. Wentylatory wróciły do ustawień BIOS.", new[] { "No processor temperature reading. The fans are back on the BIOS settings.", "Kein Messwert der Prozessortemperatur. Die Lüfter laufen wieder mit den BIOS-Einstellungen." } },
            { "Nie udało się ustawić {0}: {1}", new[] { "Could not set {0}: {1}", "{0} ließ sich nicht einstellen: {1}" } },
            { "Usługa dźwięku", new[] { "The audio service", "Der Audiodienst" } },
            { "Usługa dźwięku nie jest dostępna", new[] { "The audio service is not available", "Der Audiodienst ist nicht verfügbar" } },
            { "Usługa Docker Desktop", new[] { "The Docker Desktop service", "Der Docker-Desktop-Dienst" } },
            { "Docker Desktop nie jest zainstalowany", new[] { "Docker Desktop is not installed", "Docker Desktop ist nicht installiert" } },
            { "Usługa WSL", new[] { "The WSL service", "Der WSL-Dienst" } },
            { "WSL nie jest zainstalowany", new[] { "WSL is not installed", "WSL ist nicht installiert" } },
            { "PostgreSQL nie jest zainstalowany", new[] { "PostgreSQL is not installed", "PostgreSQL ist nicht installiert" } },
            { "Nieznane polecenie", new[] { "Unknown command", "Unbekannter Befehl" } },
            { "Poprzednie polecenie jeszcze trwa", new[] { "The previous command is still running", "Der vorige Befehl läuft noch" } },
            { "Za dużo poleceń dla usług w krótkim czasie. Spróbuj za minutę.", new[] { "Too many service commands in a short time. Try again in a minute.", "Zu viele Dienstbefehle in kurzer Zeit. Versuche es in einer Minute noch einmal." } },
            { "Zezwolić Deckly na tę akcję?", new[] { "Allow Deckly to do this?", "Deckly diese Aktion erlauben?" } },
            { "Deckly prosi o {0}.", new[] { "Deckly asks to {0}.", "Deckly möchte {0}." } },
            { "Zezwól tylko wtedy, gdy to Ty o to prosisz, na przykład z telefonu.", new[] { "Allow this only if you are the one asking, for example from your phone.", "Lass das nur zu, wenn die Anfrage von dir kommt, zum Beispiel vom Handy." } },
            { "Nie potwierdzono na komputerze", new[] { "Not confirmed on the computer", "Am Computer nicht bestätigt" } },
            { "Odmowa na komputerze: {0}", new[] { "Declined on the computer: {0}", "Am Computer abgelehnt: {0}" } },
            { "Nie udało się: {0}", new[] { "It failed: {0}", "Fehlgeschlagen: {0}" } },
            { "ponowne uruchomienie usługi dźwięku Windows", new[] { "restart the Windows audio service", "den Windows-Audiodienst neu starten" } },
            { "ponowne uruchomienie usługi Docker Desktop", new[] { "restart the Docker Desktop service", "den Docker-Desktop-Dienst neu starten" } },
            { "ponowne uruchomienie usługi WSL", new[] { "restart the WSL service", "den WSL-Dienst neu starten" } },
            { "włączenie PostgreSQL", new[] { "start PostgreSQL", "PostgreSQL starten" } },
            { "zatrzymanie PostgreSQL", new[] { "stop PostgreSQL", "PostgreSQL anhalten" } },
            { "ponowne uruchomienie PostgreSQL", new[] { "restart PostgreSQL", "PostgreSQL neu starten" } },
            { "Nie udało się zapisać ustawienia potwierdzania: {0}", new[] { "The confirmation setting could not be saved: {0}", "Die Einstellung zur Bestätigung konnte nicht gespeichert werden: {0}" } },
            { "Usługi czekają teraz na potwierdzenie na komputerze", new[] { "Services now wait for confirmation on the computer", "Dienste warten jetzt auf die Bestätigung am Computer" } },
            { "Wyłączyć potwierdzanie na komputerze?", new[] { "Turn off confirmation on the computer?", "Bestätigung am Computer ausschalten?" } },
            { "Deckly prosi o wyłączenie potwierdzania usług. Potem Docker, WSL, dźwięk i PostgreSQL będzie można uruchamiać ponownie z telefonu bez kliknięcia tutaj.", new[] { "Deckly asks to turn off the confirmation of services. After that Docker, WSL, audio and PostgreSQL can be restarted from a phone without a click here.", "Deckly möchte die Bestätigung für Dienste ausschalten. Danach lassen sich Docker, WSL, Audio und PostgreSQL vom Handy neu starten, ohne dass hier jemand klickt." } },
            { "Potwierdzanie usług zostaje włączone, bo nikt go nie wyłączył na komputerze", new[] { "The confirmation of services stays on, because nobody turned it off on the computer", "Die Bestätigung für Dienste bleibt an, weil sie am Computer niemand ausgeschaltet hat" } },
            { "Potwierdzanie usług na komputerze wyłączone", new[] { "The confirmation of services on the computer is off", "Die Bestätigung für Dienste am Computer ist aus" } },
            { "Nie udało się pokazać pytania na komputerze: {0}", new[] { "The question could not be shown on the computer: {0}", "Die Frage konnte am Computer nicht angezeigt werden: {0}" } },
            { "{0} jest wyłączony w systemie", new[] { "{0} is disabled in Windows", "{0} ist in Windows deaktiviert" } },
            { "{0} już działa", new[] { "{0} is already running", "{0} läuft bereits" } },
            { "{0} nie uruchomił się w 20 s", new[] { "{0} did not start within 20 s", "{0} ist nicht innerhalb von 20 s gestartet" } },
            { "{0} działa", new[] { "{0} is running", "{0} läuft" } },
            { "{0} już jest zatrzymany", new[] { "{0} is already stopped", "{0} ist bereits angehalten" } },
            { "{0} nie zatrzymał się w 20 s", new[] { "{0} did not stop within 20 s", "{0} hat nicht innerhalb von 20 s angehalten" } },
            { "{0} zatrzymany", new[] { "{0} stopped", "{0} angehalten" } },
            { "{0} jest wyłączona w systemie", new[] { "{0} is disabled in Windows", "{0} ist in Windows deaktiviert" } },
            { "{0} nie zatrzymała się w 20 s", new[] { "{0} did not stop within 20 s", "{0} hat nicht innerhalb von 20 s angehalten" } },
            { "{0} nie uruchomiła się w 20 s", new[] { "{0} did not start within 20 s", "{0} ist nicht innerhalb von 20 s gestartet" } },
            { "{0} uruchomiona ponownie", new[] { "{0} was restarted", "{0} wurde neu gestartet" } },
        };
    }
}
