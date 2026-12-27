; Install for the current user. No elevated privileges or changes to login startup.
[Setup]
AppId=com.siddhvasudev.svara.live
AppName=Svara
AppVersion={#SvaraVersion}
AppPublisher=Svara
AppPublisherURL=https://svara.siddhvasudev.com/
DefaultDirName={localappdata}\Programs\Svara
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableDirPage=yes
DisableFinishedPage=yes
DisableReadyPage=no
DisableStartupPrompt=yes
AppMutex=MyWhisper_SingleInstance
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\Svara.exe
SetupIconFile=..\assets\icon.ico
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
OutputDir=..\dist
OutputBaseFilename=Svara-Windows-x64-Setup

[Files]
Source: "..\dist\Svara\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Svara"; Filename: "{app}\Svara.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\Svara.exe"; WorkingDir: "{app}"; Flags: nowait skipifsilent
