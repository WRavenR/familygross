; Установщик «Семейного бюджета» (Rust/Tauri) — порт поведения установщика Electron-версии:
; установка в каталог пользователя (без администратора), ярлыки, «Приложения и возможности»,
; удаление не трогает данные бюджета (%APPDATA%\Family Gross).
; Обновление: если в реестре уже есть запись о предыдущей версии — она сначала удаляется,
; а установка выполняется в тот же каталог (если каталог не задан явно через /D=).
Unicode true
Name "Семейный бюджет"
OutFile "..\release\FamilyGross-rs-2.0.0-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\FamilyGross"
RequestExecutionLevel user
SetCompressor /SOLID lzma

VIProductVersion "2.0.0.0"
VIAddVersionKey "ProductName" "Семейный бюджет"
VIAddVersionKey "ProductVersion" "2.0.0"
VIAddVersionKey "FileVersion" "2.0.0"
VIAddVersionKey "CompanyName" "FamilyGross"
VIAddVersionKey "LegalCopyright" "FamilyGross"
VIAddVersionKey "FileDescription" "Семейный бюджет — установщик"
Icon "..\icons\icon.ico"

!include "MUI2.nsh"
!include "LogicLib.nsh"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"

Var OldInstDir
Var OldUninstallString

Function CheckAppRunning
  ; $0: 0 — программа не запущена; 1 — запущена
  nsExec::Exec 'powershell -NoProfile -NonInteractive -Command "if (Get-Process familygross -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"'
  Pop $0
FunctionEnd

Function .onInit
  Call CheckAppRunning
  ${If} $0 != 0
    IfSilent kill_running
    ; Интерактивный режим: просим пользователя закрыть программу
retry_loop:
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Программа «Семейный бюджет» сейчас запущена.$\r$\n$\r$\nЗакройте программу и нажмите «Повтор», чтобы продолжить установку, или «Отмена», чтобы прервать её." /SD IDRETRY IDCANCEL oninit_abort
    Call CheckAppRunning
    ${If} $0 != 0
      Goto retry_loop
    ${EndIf}
  ${EndIf}
  Goto init_done
kill_running:
  ; Тихий режим: принудительно закрываем программу
  nsExec::Exec 'taskkill /IM familygross.exe /F'
  Pop $0
  Sleep 800
init_done:
  ; Ищем предыдущую версию в реестре (установка для текущего пользователя)
  ReadRegStr $OldInstDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "InstallLocation"
  ReadRegStr $OldUninstallString HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "UninstallString"
  ; Если каталог установки не задан явно (/D=) и найдена старая версия — обновляем на месте
  ${If} $INSTDIR == "$LOCALAPPDATA\Programs\FamilyGross"
    ${If} $OldInstDir != ""
      StrCpy $INSTDIR $OldInstDir
    ${EndIf}
  ${EndIf}
  Goto init_end
oninit_abort:
  Abort
init_end:
FunctionEnd

Section "Семейный бюджет" SecApp
  SectionIn RO

  ; === Обновление: сначала удаляем предыдущую версию, если она есть ===
  ${If} $OldUninstallString != ""
    ${If} $OldInstDir != ""
      StrCpy $2 "$OldInstDir\Uninstall семейный бюджет.exe"
      IfFileExists $2 do_old_uninstall
      Goto old_cleanup
      do_old_uninstall:
      ; Тихое удаление старой версии; самоудаление не срабатывает
      ; (файл занят), поэтому остатки дочищаем ниже
      ExecWait '"$OldInstDir\Uninstall семейный бюджет.exe" /S'
      Pop $0
      Sleep 500
      Goto old_cleanup
      old_cleanup:
      Delete "$OldInstDir\Uninstall семейный бюджет.exe"
      Delete "$OldInstDir\familygross.exe"
      RMDir "$OldInstDir"
    ${EndIf}
  ${EndIf}

  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR"
  File "..\target\release\familygross.exe"

  CreateDirectory "$SMPROGRAMS\Семейный бюджет"
  CreateShortcut "$SMPROGRAMS\Семейный бюджет\Семейный бюджет.lnk" "$INSTDIR\familygross.exe" "" "$INSTDIR\familygross.exe" 0
  CreateShortcut "$DESKTOP\Семейный бюджет.lnk" "$INSTDIR\familygross.exe" "" "$INSTDIR\familygross.exe" 0

  WriteUninstaller "$INSTDIR\Uninstall семейный бюджет.exe"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "DisplayName" "Семейный бюджет"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "DisplayVersion" "2.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "Publisher" "FamilyGross"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "DisplayIcon" "$INSTDIR\familygross.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "UninstallString" '"$INSTDIR\Uninstall семейный бюджет.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "URLInfoAbout" "https://github.com/WRavenR/familygross"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Семейный бюджет.lnk"
  Delete "$SMPROGRAMS\Семейный бюджет\Семейный бюджет.lnk"
  RMDir "$SMPROGRAMS\Семейный бюджет"
  Delete "$INSTDIR\Uninstall семейный бюджет.exe"
  Delete "$INSTDIR\familygross.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FamilyGrossRS"
  ; Данные бюджета (%APPDATA%\Family Gross) остаются — как и в Electron-версии.
SectionEnd