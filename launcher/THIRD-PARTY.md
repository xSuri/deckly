# Biblioteki w launcher/webview2

Okno panelu w programie startowym (`Deckly.exe`) korzysta z Microsoft Edge WebView2 SDK w wersji 1.0.4370.26
(paczka NuGet `Microsoft.Web.WebView2`, https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26).
Folder pobiera `launcher/fetch-webview2.js` (`npm install` albo `npm run build:app`): sprawdza SHA-512 paczki
z katalogu NuGet i podpis Authenticode "Microsoft Corporation" każdej biblioteki. Pliki są niezmienione.

| Plik | Licencja |
| --- | --- |
| Microsoft.Web.WebView2.Core.dll | BSD-3-Clause (`launcher/webview2/LICENSE.txt`) |
| Microsoft.Web.WebView2.WinForms.dll | BSD-3-Clause |
| x64, x86, arm64 / WebView2Loader.dll | BSD-3-Clause |

Sam silnik (Microsoft Edge WebView2 Runtime) nie jest dołączony: jest częścią Windows 11 (i większości Windows 10)
i aktualizuje się razem z Edge. Bez niego program otwiera panel w przeglądarce jak dawniej.
