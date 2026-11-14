# Дополнительные макросы NSIS. electron-builder автоматически подключает этот файл
# (build/installer.nsh) в скрипт установщика, сюда же видны макросы для uninstaller.

!macro customInstall
  ; «Приложения и возможности» Windows показывает каталог установки: шаблоны
  ; electron-builder пишут InstallLocation только в свой собственный ключ,
  ; поэтому добавляем его в ключ Uninstall.
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
!macroend

!macro customUnInstall
  ; Uninstall.exe запускается из каталога установки: его рабочий каталог удерживает папку,
  ; и после удаления всех файлов она оставалась пустой. Отходим во временный каталог
  ; (PLUGINSDIR) и удаляем пустую папку установки.
  System::Call 'kernel32::SetCurrentDirectory(t "$PLUGINSDIR")'
  RMDir "$INSTDIR"
!macroend
