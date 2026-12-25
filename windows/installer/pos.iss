; WIN1c: the installer of the AllInOne POS app for Windows. One script, two editions: build.ps1 calls it once for each.
; Next, Install, Finish: no questions, no administrator, nothing to set up. The same file installs and updates.
; ISCC /DEdition=grocery /DAppVersion=3.2.1 /DFiles=<published app> /DIcon=<pos.ico> /DWebView2=<bootstrapper> /DSetupName=<name without .exe> pos.iss

#if Edition == "grocery"
  #define AppName "AllInOne POS Grocery"
  #define AppFolder "AllInOnePOS.Grocery"
  #define AppGuid "6C1B7C0E-6A5B-4E0B-9D61-0C5E1F0B7A21"
#else
  #define AppName "AllInOne POS Restaurant"
  #define AppFolder "AllInOnePOS.Restaurant"
  #define AppGuid "0F0D5B52-93E1-4C35-8B0E-7D2A4D9E6C13"
#endif

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Vyom Solutions
AppPublisherURL=https://vyompos.in
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\{#AppFolder}
UninstallFilesDir={app}\uninstall
UninstallDisplayIcon={app}\AllInOnePOS.exe
UninstallDisplayName={#AppName}
OutputBaseFilename={#SetupName}
SetupIconFile={#Icon}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableWelcomePage=no
DisableDirPage=yes
DisableProgramGroupPage=yes
CloseApplications=force
RestartApplications=no

[Messages]
WelcomeLabel2=This installs [name/ver] on this PC.
ClickNext=Click Next, then Install. There is nothing to choose.

[InstallDelete]
; Files of an older version that the new one no longer has.
Type: files; Name: "{app}\*.dll"

[Files]
Source: "{#Files}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
Source: "{#WebView2}"; DestName: "webview2.exe"; Flags: dontcopy

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\AllInOnePOS.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\AllInOnePOS.exe"

[Registry]
; The app writes this value itself (Start with Windows); removing the app removes it.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "{#AppFolder}"; ValueType: none; Flags: uninsdeletevalue

[Run]
Filename: "{app}\AllInOnePOS.exe"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; An update started by the app itself runs without windows and opens the POS again.
Filename: "{app}\AllInOnePOS.exe"; Flags: nowait; Check: OpenAfterUpdate

[Code]
const
  WebViewKey = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function OpenAfterUpdate: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:open|yes}') = 'yes');
end;

function HasVersion(Root: Integer; Key: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function HasWebView2: Boolean;
begin
  Result := HasVersion(HKLM32, 'SOFTWARE\' + WebViewKey) or HasVersion(HKCU, 'Software\' + WebViewKey);
end;

{ The app that started this update closes itself; give it a moment before its files are replaced. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Tries: Integer;
begin
  Tries := 0;
  while CheckForMutexes('Local\{#AppFolder}') and (Tries < 40) do begin
    Sleep(250);
    Tries := Tries + 1;
  end;
  Result := '';
end;

{ Windows 11 and an up-to-date Windows 10 have WebView2 already; an older PC gets it from Microsoft (needs internet). }
procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if (CurStep = ssPostInstall) and not HasWebView2 then begin
    ExtractTemporaryFile('webview2.exe');
    if not Exec(ExpandConstant('{tmp}\webview2.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code) or not HasWebView2 then
      SuppressibleMsgBox('One part of Windows (Microsoft Edge WebView2) could not be installed. Connect this PC to the internet and run this installer again.', mbError, MB_OK, IDOK);
  end;
end;

{ The sign-in, the settings and orders taken without internet are kept, unless the user says otherwise. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data: String;
begin
  if CurUninstallStep <> usPostUninstall then exit;
  Data := ExpandConstant('{localappdata}\{#AppFolder}');
  if DirExists(Data) and not UninstallSilent and
    (MsgBox('Delete the sign-in and settings of {#AppName} on this PC too?' + #13#10#13#10 + 'Bills in your account are not touched. Orders taken without internet that were not sent yet would be lost.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES) then
    DelTree(Data, True, True, True);
end;
