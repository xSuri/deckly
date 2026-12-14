# Biblioteki w admin/lib

Pomocnik administratora (`deck-admin.exe`) korzysta z biblioteki LibreHardwareMonitor w wersji 0.9.6
(paczka `LibreHardwareMonitor.zip` dla .NET Framework z wydania
https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/tag/v0.9.6, SHA-256
`086d9f1b5a99e643edc2cfaaac16051685b551e4c5ac0b32a57c58c0e529c001`). Pliki są niezmienione.

| Plik | Projekt | Licencja |
| --- | --- | --- |
| LibreHardwareMonitorLib.dll | https://github.com/LibreHardwareMonitor/LibreHardwareMonitor | MPL-2.0 (`LICENSE-LibreHardwareMonitor.txt`) |
| BlackSharp.Core.dll | https://github.com/Blacktempel/BlackSharp | MPL-2.0 |
| DiskInfoToolkit.dll | https://github.com/Blacktempel/DiskInfoToolkit | MPL-2.0 |
| RAMSPDToolkit-NDD.dll | https://github.com/Blacktempel/RAMSPDToolkit | MPL-2.0 |
| HidSharp.dll | https://github.com/IntergatedCircuits/HidSharp | Apache-2.0 (`LICENSE-Apache-2.0.txt`) |
| System.Memory.dll, System.Buffers.dll, System.Numerics.Vectors.dll, System.Runtime.CompilerServices.Unsafe.dll | https://github.com/dotnet/runtime | MIT |

Sterownik PawnIO (https://pawnio.eu, wydania https://github.com/namazso/PawnIO.Setup) nie jest dołączony.
Instaluje się go osobno, jeden raz: `PawnIO_setup.exe -install -silent` (podpisany instalator, okno UAC).
