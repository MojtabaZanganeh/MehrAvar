[Setup]
AppId=ir.mehravar.warehouse
AppName=MehrAvar
AppVersion=1.0.0
DefaultDirName={localappdata}\Programs\MehrAvar
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
WizardStyle=modern
SetupIconFile=icons\icon.ico
UninstallDisplayIcon={app}\MehrAvar.exe
OutputDir=dist
OutputBaseFilename=MehrAvar-Setup-x64
Compression=lzma2
SolidCompression=yes

[Files]
Source: "target\release\mehravar.exe"; DestDir: "{app}"; DestName: "MehrAvar.exe"; Flags: ignoreversion
Source: "{src}\font\ravi-vf.ttf"; DestDir: "{app}\font"; Flags: external skipifsourcedoesntexist ignoreversion

[Icons]
Name: "{autoprograms}\MehrAvar"; Filename: "{app}\MehrAvar.exe"

[Run]
Filename: "{app}\MehrAvar.exe"; Description: "Launch MehrAvar"; Flags: nowait postinstall skipifsilent
