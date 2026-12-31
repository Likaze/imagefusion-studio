@echo off
cd /d "%~dp0"
copy /b /y part00.bin+part01.bin+part02.bin+part03.bin+part04.bin+part05.bin+part06.bin+part07.bin+part08.bin+part09.bin+part10.bin+part11.bin+part12.bin+part13.bin+part14.bin+part15.bin+part16.bin+part17.bin+part18.bin+part19.bin+part20.bin+part21.bin+part22.bin "ImageFusion-Studio-2.1.4-Setup-x64.exe" >nul || exit /b 1
powershell -NoProfile -Command "if ((Get-FileHash 'ImageFusion-Studio-2.1.4-Setup-x64.exe').Hash -ne '5c0184c48017d183f4a4d399be7fb46f4ca7bfafac259549fcf50617c94952f9') { exit 1 }"
if errorlevel 1 (echo Checksum failed & pause & exit /b 1)
start "" "ImageFusion-Studio-2.1.4-Setup-x64.exe"
