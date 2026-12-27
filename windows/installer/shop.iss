; WIN2c: the offline shop PC of AllInOne POS: server, database and app on this PC, for the whole shop, without internet.
; One script, two editions (build-shop.ps1 calls it for each). Next, Install, Finish; Windows asks for the administrator once.
; The same file installs, updates and repairs. Each version has its own folder, so an update that does not start goes back by itself.
; ISCC /DEdition=grocery /DAppVersion=3.2.2 /DFiles=<server, pgsql, app> /DIcon=<pos.ico> /DWebView2=<bootstrapper> /DSetupName=<name> shop.iss
; HELP2: POS_AI_GB, POS_AI_MODEL, POS_AI_PROGRAM, POS_AI_MEMORY_GB and POS_AI_DISK_GB come from build-shop.ps1, only when the AI helper is released.

#define AiGb GetEnv("POS_AI_GB")
#define AiModel GetEnv("POS_AI_MODEL")
#define AiProgram GetEnv("POS_AI_PROGRAM")
#define AiMemoryGb GetEnv("POS_AI_MEMORY_GB")
#define AiDiskGb GetEnv("POS_AI_DISK_GB")

#if Edition == "grocery"
  #define AppName "AllInOne POS Grocery Shop PC"
  #define AppFolder "AllInOnePOS.Grocery.Shop"
  #define AppGuid "B7D3E0A4-2C56-4B7E-9F0A-5E1C8D2A7F34"
#else
  #define AppName "AllInOne POS Restaurant Shop PC"
  #define AppFolder "AllInOnePOS.Restaurant.Shop"
  #define AppGuid "4E9A6B18-7D0F-4C62-8A35-9B2F6C0D1E57"
#endif

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Vyom Solutions
AppPublisherURL=https://vyompos.in
VersionInfoVersion={#AppVersion}
DefaultDirName={commonpf64}\{#AppFolder}
UninstallFilesDir={app}\uninstall
UninstallDisplayIcon={app}\{#AppVersion}\app\AllInOnePOS.exe
UninstallDisplayName={#AppName}
OutputBaseFilename={#SetupName}
SetupIconFile={#Icon}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
LZMADictionarySize=131072
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableWelcomePage=no
DisableDirPage=yes
UsePreviousAppDir=no
DisableProgramGroupPage=yes
CloseApplications=no
ExtraDiskSpaceRequired=2147483648

[Messages]
WelcomeLabel2=This installs [name/ver]. The POS, the database and all bills are on this PC, so billing works without internet. Tills and kitchen screens use it over the shop's Wi-Fi or network.
ClickNext=Click Next, then Install. There is nothing to choose.

[Files]
Source: "{#Files}\*"; DestDir: "{app}\{#AppVersion}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#WebView2}"; DestName: "webview2.exe"; Flags: dontcopy

#if AiGb != ""
; No internet at the shop: both files may lie next to this installer on the USB disk. The server checks them before it uses them.
Source: "{src}\{#AiProgram}"; DestDir: "{commonappdata}\AllInOnePOS\help-ai"; Flags: external skipifsourcedoesntexist ignoreversion uninsneveruninstall; Check: WantsAi
Source: "{src}\{#AiModel}"; DestDir: "{commonappdata}\AllInOnePOS\help-ai"; Flags: external skipifsourcedoesntexist ignoreversion uninsneveruninstall; Check: WantsAi
#endif

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppVersion}\app\AllInOnePOS.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppVersion}\app\AllInOnePOS.exe"

[Run]
Filename: "{app}\{#AppVersion}\app\AllInOnePOS.exe"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent runasoriginaluser; Check: IsReady
; An update started by the app itself has no last page; the app opens again by itself.
Filename: "{app}\{#AppVersion}\app\AllInOnePOS.exe"; Flags: nowait runasoriginaluser; Check: OpenAfterUpdate

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
const
  WebViewKey = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

var
  SetupCode: Integer;

#if AiGb != ""
{ HELP2: one tick on the page before Install; not on a weak PC, and never again after the first choice (then it is in Admin). }
var
  AiBox: TNewCheckBox;

function GetPhysicallyInstalledSystemMemory(var Kilobytes: Int64): Integer;
  external 'GetPhysicallyInstalledSystemMemory@kernel32.dll stdcall';

function MayHaveAi: Boolean;
var
  Kilobytes, Free, Total: Int64;
begin
  Result := not FileExists(ExpandConstant('{commonappdata}\AllInOnePOS\help-ai\state.json'))
    and (GetPhysicallyInstalledSystemMemory(Kilobytes) <> 0) and (Kilobytes div 1048576 >= {#AiMemoryGb})
    and GetSpaceOnDisk64(ExpandConstant('{sd}\'), Free, Total) and (Free div 1073741824 >= {#AiDiskGb});
end;

procedure InitializeWizard;
begin
  { An update that the app starts itself asks nothing, so it adds nothing. }
  if WizardSilent or not MayHaveAi then exit;
  AiBox := TNewCheckBox.Create(WizardForm);
  AiBox.Parent := WizardForm.ReadyPage;
  AiBox.Left := WizardForm.ReadyMemo.Left;
  AiBox.Width := WizardForm.ReadyMemo.Width;
  AiBox.Height := ScaleY(20);
  AiBox.Top := WizardForm.ReadyMemo.Top + WizardForm.ReadyMemo.Height - AiBox.Height;
  AiBox.Caption := 'Help with AI (about {#AiGb} GB, needs internet once)';
  AiBox.Checked := True;
  WizardForm.ReadyMemo.Height := WizardForm.ReadyMemo.Height - AiBox.Height - ScaleY(8);
end;

{ Without windows only when asked: /helpai=yes }
function WantsAi: Boolean;
begin
  if AiBox <> nil then Result := AiBox.Checked
  else Result := WizardSilent and (ExpandConstant('{param:helpai|no}') = 'yes') and MayHaveAi;
end;

function AiArgument: String;
begin
  Result := '';
  if WantsAi then Result := ' --help-ai yes'
  else if AiBox <> nil then Result := ' --help-ai no';
end;
#else
function AiArgument: String;
begin
  Result := '';
end;
#endif

function IsReady: Boolean;
begin
  Result := SetupCode <> 1;
end;

function OpenAfterUpdate: Boolean;
begin
  Result := WizardSilent and IsReady and (ExpandConstant('{param:open|yes}') = 'yes');
end;

{ For an installation without windows: 0 done, 11 failed, 12 the version before runs again. }
function GetCustomSetupExitCode: Integer;
begin
  Result := 0;
  if SetupCode <> 0 then Result := 10 + SetupCode;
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

{ The same version again (a repair): its services hold the files. A newer version has its own folder and stops nothing yet. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code, Tries: Integer;
begin
  Tries := 0;
  while CheckForMutexes('Local\{#AppFolder}') and (Tries < 40) do begin
    Sleep(250);
    Tries := Tries + 1;
  end;
  if DirExists(ExpandConstant('{app}\{#AppVersion}\server')) then
    Exec(ExpandConstant('{app}\{#AppVersion}\server\pos-shop.exe'), 'stop --edition {#Edition}', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

procedure SetUpShop;
var
  MessageFile: String;
  Text: AnsiString;
begin
  WizardForm.StatusLabel.Caption := 'Setting up the database and starting the POS. This takes a few minutes the first time.';
  WizardForm.FilenameLabel.Caption := '';
  MessageFile := ExpandConstant('{tmp}\message.txt');
  if not Exec(ExpandConstant('{app}\{#AppVersion}\server\pos-shop.exe'),
    'install --edition {#Edition} --version {#AppVersion} --app "' + ExpandConstant('{app}') + '" --message "' + MessageFile + '"' + AiArgument,
    '', SW_HIDE, ewWaitUntilTerminated, SetupCode) then SetupCode := 1;
  if SetupCode = 0 then exit;
  if SetupCode <> 2 then SetupCode := 1;
  if not LoadStringFromFile(MessageFile, Text) then Text := 'The POS could not be set up.';
  if SetupCode = 1 then Text := Text + #13#10#13#10 + 'Run this installer again. If it happens again, send support this file: ' + ExpandConstant('{commonappdata}\AllInOnePOS\logs\setup.log');
  SuppressibleMsgBox(String(Text), mbError, MB_OK, IDOK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep <> ssPostInstall then exit;
  SetUpShop;
  if not HasWebView2 then begin
    ExtractTemporaryFile('webview2.exe');
    if not Exec(ExpandConstant('{tmp}\webview2.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code) or not HasWebView2 then
      SuppressibleMsgBox('The POS is installed. Its window needs one part of Windows (Microsoft Edge WebView2) that this PC does not have. Connect the PC to the internet once and run this installer again, or open http://localhost in the browser.', mbInformation, MB_OK, IDOK);
  end;
end;

{ The bills stay on this PC, unless the user twice says otherwise. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
  Arguments: String;
begin
  if CurUninstallStep <> usUninstall then exit;
  Arguments := 'uninstall --edition {#Edition}';
  if not UninstallSilent and
    (MsgBox('Delete all bills, products and customers of this shop too?' + #13#10#13#10 + 'Click No to keep them on this PC: installing the POS again brings them back.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES) and
    (MsgBox('Everything of this shop will be gone for ever. Bills must be kept for years for GST; is there a backup on the USB disk?' + #13#10#13#10 + 'Delete everything now?', mbCriticalError, MB_YESNO or MB_DEFBUTTON2) = IDYES) then
    Arguments := Arguments + ' --delete-data';
  Exec(ExpandConstant('{app}\{#AppVersion}\server\pos-shop.exe'), Arguments, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
