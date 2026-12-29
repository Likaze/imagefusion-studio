Unicode true
RequestExecutionLevel user
ManifestDPIAware true
ManifestSupportedOS all
SetCompressor zlib
CRCCheck force
AllowSkipFiles off
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "WordFunc.nsh"
!include "version.nsh"

!define APP "ImageFusion Studio"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\Likaze.ImageFusionStudio"
!define OWNER "Likaze.ImageFusionStudio"
!define MARK "$INSTDIR\.ifs-setup.ini"
Name "${APP}"
OutFile "ImageFusion-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\ImageFusion Studio"
BrandingText "ImageFusion Studio  ${VERSION}   |   Windows x64"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "ImageFusion Studio contributors"
!define MUI_ICON "payload\tools\mica.ico"
!define MUI_UNICON "payload\tools\mica.ico"
!define MUI_ABORTWARNING
!define MUI_DIRECTORYPAGE_TEXT_TOP "升级安装版请先退出工作室，选择原安装目录。安装程序会保留 data 下的模型、作品和设置。新装会创建桌面和开始菜单快捷方式。请勿覆盖便携版。"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "ImageFusion Studio 安装完成"
!define MUI_FINISHPAGE_TEXT "可以从桌面或开始菜单打开工作室。$\r$\n$\r$\n如需迁移旧便携版，请取消下方勾选，首次启动前把旧目录拖到新目录里的 Migrate.cmd。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\ImageFusion.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 ImageFusion Studio"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除程序和快捷方式。data 文件夹中的模型、作品和草稿会保留，重新安装到同一目录即可继续使用。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Var Previous
Var LinkName
Var Guard
!macro SetupContext
  SetShellVarContext current
  SetRegView 64
  System::Call 'kernel32::CreateMutexW(p 0,i 0,w "Local\Likaze.ImageFusionStudio.Setup") p.r0 ?e'
  Pop $1
  ${If} $1 = 183
  ${OrIf} $0 = 0
    MessageBox MB_OK|MB_ICONSTOP "已有安装或卸载窗口，请先关闭。" /SD IDOK
    Abort
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "请使用 Windows 10 或 11 的 x64 版本。" /SD IDOK
    Abort
  ${EndIf}
  !insertmacro SetupContext
  ReadRegStr $Previous HKCU "${REG}" "InstallLocation"
  ${If} $Previous != ""
    ${If} ${FileExists} "$Previous\.ifs-setup.ini"
      StrCpy $INSTDIR $Previous
    ${Else}
      StrCpy $Previous ""
    ${EndIf}
  ${EndIf}
FunctionEnd

Function CheckDirectory
  StrLen $0 "$INSTDIR\data"
  ${If} $0 > 82
    MessageBox MB_OK|MB_ICONSTOP "模型引擎需要较短的路径。请选择 D:\ImageFusion 等短目录。" /SD IDOK
    Abort
  ${EndIf}
  ${If} $Previous != ""
  ${AndIf} $Previous != $INSTDIR
    MessageBox MB_OK|MB_ICONSTOP "已有安装版，请在原目录更新。更换位置前先备份数据并卸载旧版。" /SD IDOK
    Abort
  ${EndIf}
  ReadINIStr $0 "${MARK}" "Setup" "App"
  ${If} $0 == "${OWNER}"
    ReadINIStr $1 "${MARK}" "Setup" "Version"
    ${VersionCompare} "$1" "${VERSION}" $2
    ${If} $2 = 1
      MessageBox MB_OK|MB_ICONSTOP "此处有更新版本，请勿降级覆盖。" /SD IDOK
      Abort
    ${EndIf}
    Return
  ${EndIf}
  FindFirst $0 $1 "$INSTDIR\*.*"
  ${DoWhile} $1 != ""
    ${If} $1 != "."
    ${AndIf} $1 != ".."
      FindClose $0
      MessageBox MB_OK|MB_ICONSTOP "该目录已有其他文件。请选择一个新的空文件夹。" /SD IDOK
      Abort
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
FunctionEnd

!macro CheckClosed
  ${If} ${FileExists} "$INSTDIR\data\instance.lock"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\data\instance.lock",i 0x80000000,i 0,p 0,i 3,i 0,p 0) p.r0'
    ${If} $0 = -1
      MessageBox MB_OK|MB_ICONSTOP "请先从设置退出工作室，等待任务结束后再试。" /SD IDOK
      Abort
    ${EndIf}
    StrCpy $Guard $0
  ${EndIf}
!macroend
!macro Unlock
  ${If} $Guard != ""
    System::Call 'kernel32::CloseHandle(p $Guard)'
    StrCpy $Guard ""
  ${EndIf}
!macroend

Section "ImageFusion Studio"
  Call CheckDirectory
  !insertmacro CheckClosed
  SetOutPath "$INSTDIR"
  ReadINIStr $LinkName "${MARK}" "Setup" "Link"
  ${If} $LinkName != "${APP}"
  ${AndIf} $LinkName != "${APP} (x64)"
    StrCpy $LinkName "${APP}"
    ${If} ${FileExists} "$DESKTOP\$LinkName.lnk"
    ${OrIf} ${FileExists} "$SMPROGRAMS\$LinkName.lnk"
      StrCpy $LinkName "${APP} (x64)"
      ${If} ${FileExists} "$DESKTOP\$LinkName.lnk"
      ${OrIf} ${FileExists} "$SMPROGRAMS\$LinkName.lnk"
        MessageBox MB_OK|MB_ICONSTOP "同名快捷方式已存在，请先重命名。" /SD IDOK
        Abort
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ClearErrors
  WriteINIStr "${MARK}" "Setup" "App" "${OWNER}"
  WriteINIStr "${MARK}" "Setup" "Link" "$LinkName"
  IfErrors failed
  SetOverwrite on
  File /r "payload\*"
  IfErrors failed
  WriteINIStr "${MARK}" "Setup" "Version" "${VERSION}"
  IfErrors failed
  SetOutPath "$INSTDIR"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors failed
  WriteRegStr HKCU "${REG}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${REG}" "Publisher" "Likaze"
  WriteRegStr HKCU "${REG}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REG}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REG}" "DisplayIcon" '"$INSTDIR\ImageFusion.exe",0'
  WriteRegStr HKCU "${REG}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REG}" "NoModify" 1
  WriteRegDWORD HKCU "${REG}" "NoRepair" 1
  WriteRegDWORD HKCU "${REG}" "EstimatedSize" ${SIZE_KIB}
  IfErrors failed
  CreateShortcut "$SMPROGRAMS\$LinkName.lnk" "$INSTDIR\ImageFusion.exe" "" "$INSTDIR\ImageFusion.exe" 0
  IfErrors failed
  CreateShortcut "$DESKTOP\$LinkName.lnk" "$INSTDIR\ImageFusion.exe" "" "$INSTDIR\ImageFusion.exe" 0
  IfErrors failed
  !insertmacro Unlock
  Goto done
  failed:
    MessageBox MB_OK|MB_ICONSTOP "无法完成安装或创建快捷方式。请检查当前用户的目录写入权限后重新运行安装程序。" /SD IDOK
    Abort
  done:
SectionEnd

Function un.onInit
  !insertmacro SetupContext
  ReadRegStr $Previous HKCU "${REG}" "InstallLocation"
  ReadINIStr $0 "${MARK}" "Setup" "App"
  ${If} $Previous != $INSTDIR
  ${OrIf} $0 != "${OWNER}"
    MessageBox MB_OK|MB_ICONSTOP "未找到匹配的安装记录，已停止卸载。" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section "Uninstall"
  !insertmacro CheckClosed
  SetOutPath "$TEMP"
  ClearErrors
  Delete "$INSTDIR\ImageFusion.exe"
  IfErrors stillRunning
  !include "remove.nsh"
  ReadINIStr $LinkName "${MARK}" "Setup" "Link"
  ${If} $LinkName == "${APP}"
  ${OrIf} $LinkName == "${APP} (x64)"
    Delete "$DESKTOP\$LinkName.lnk"
    Delete "$SMPROGRAMS\$LinkName.lnk"
  ${EndIf}
  DeleteRegKey HKCU "${REG}"
  Delete "$INSTDIR\Uninstall.exe"
  !insertmacro Unlock
  ${If} ${FileExists} "$INSTDIR\data\*.*"
    DeleteINIStr "${MARK}" "Setup" "Link"
  ${Else}
    Delete "${MARK}"
  ${EndIf}
  RMDir "$INSTDIR"
  Goto done
  stillRunning:
    MessageBox MB_OK|MB_ICONSTOP "请先关闭工作室，再重新卸载。" /SD IDOK
    Abort
  done:
SectionEnd
