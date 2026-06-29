@echo off
REM install-windows.bat - install JPlak on Windows without a ZXP installer.
REM Put this file in the SAME folder as jplak.zxp, then double-click it.
REM No admin rights needed (per-user install + per-user registry).

setlocal
set "EXTID=com.durante.acrylic-stack-cep"
set "DEST=%APPDATA%\Adobe\CEP\extensions\%EXTID%"
set "ZXP=%~dp0jplak.zxp"

echo JPlak - Windows install
echo.

if not exist "%ZXP%" (
  echo ERROR: jplak.zxp was not found next to this script.
  echo Put install-windows.bat and jplak.zxp in the same folder.
  pause
  exit /b 1
)

echo Enabling CEP debug mode...
reg add "HKCU\Software\Adobe\CSXS.12" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add "HKCU\Software\Adobe\CSXS.11" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add "HKCU\Software\Adobe\CSXS.10" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1

echo Installing to %DEST% ...
if exist "%DEST%" rmdir /s /q "%DEST%"

powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('%ZXP%','%DEST%')"
if errorlevel 1 (
  echo ERROR: could not extract jplak.zxp.
  pause
  exit /b 1
)

echo.
echo Done.
echo   1) Fully quit Illustrator if it is running.
echo   2) Reopen Illustrator.
echo   3) Window ^> Extensions ^> JPlak
echo.
pause
