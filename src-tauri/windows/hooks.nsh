; Hooks into the installer that Tauri writes for Windows.

!macro NSIS_HOOK_POSTINSTALL
  ; Windows keeps the icons of the programs it has shown, and the taskbar
  ; takes the icon of a running program from there. After an update that
  ; changed the icon it goes on showing the old one unless it is told that
  ; icons changed: SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, 0, 0).
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend
