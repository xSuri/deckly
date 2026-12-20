#ifndef AppId
  #error Run it through: node scripts/release.js
#endif

[Setup]
AppId={#AppId}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
DefaultDirName={localappdata}\Programs\{#AppId}
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir={#OutputDir}
OutputBaseFilename={#AppId}-{#AppVersion}-setup
#ifdef IconFile
SetupIconFile={#IconFile}
#endif
UninstallDisplayIcon={app}\{#ExeName}
UninstallDisplayName={#AppName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=auto
CloseApplications=no
RestartApplications=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "pl"; MessagesFile: "compiler:Languages\Polish.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[CustomMessages]
en.StartMenuShortcut=Start menu shortcut
pl.StartMenuShortcut=Skrót w menu Start
de.StartMenuShortcut=Verknüpfung im Startmenü
en.DesktopShortcut=Desktop shortcut
pl.DesktopShortcut=Skrót na pulpicie
de.DesktopShortcut=Verknüpfung auf dem Desktop
en.StartWithWindows=Start with Windows
pl.StartWithWindows=Uruchamiaj razem z Windows
de.StartWithWindows=Mit Windows starten
en.RunNow=Start %1
pl.RunNow=Uruchom %1
de.RunNow=%1 starten

[Tasks]
Name: "startmenu"; Description: "{cm:StartMenuShortcut}"
Name: "desktop"; Description: "{cm:DesktopShortcut}"; Flags: unchecked
Name: "autostart"; Description: "{cm:StartWithWindows}"

[Files]
Source: "{#StageDir}\host\{#ExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\app\*"; DestDir: "{app}\app\{#AppVersion}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StageDir}\current.json"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\{#AppName}"; Filename: "{app}\{#ExeName}"; Tasks: startmenu
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\{#ExeName}"; Tasks: desktop
Name: "{userstartup}\{#AppName}"; Filename: "{app}\{#ExeName}"; Parameters: "--background"; Tasks: autostart

[Run]
Filename: "{app}\{#ExeName}"; Description: "{cm:RunNow,{#AppName}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\{#ExeName}"; Parameters: "--uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "uninstall"

[InstallDelete]
Type: files; Name: "{app}\*.exe"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\runtime"
Type: files; Name: "{app}\current.json"
Type: files; Name: "{app}\current.json.tmp"
Type: files; Name: "{app}\*.old.exe"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  Dir: String;
  F: TFindRec;
begin
  Dir := ExpandConstant('{app}');
  if FindFirst(Dir + '\*.exe', F) then
  begin
    try
      repeat
        if Pos('.old.exe', Lowercase(F.Name)) = 0 then
          Exec(Dir + '\' + F.Name, '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code);
      until not FindNext(F);
    finally
      FindClose(F);
    end;
  end;
  Result := '';
end;
