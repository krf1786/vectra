@echo off
REM install-windows.bat - install Vectra on Windows without a ZXP installer.
REM Put this file in the SAME folder as vectra.zxp, then double-click it.
REM No admin rights needed (per-user install + per-user registry).

setlocal
set "EXTID=com.durante.acrylic-stack-cep"
set "DEST=%APPDATA%\Adobe\CEP\extensions\%EXTID%"
set "ZXP=%~dp0vectra.zxp"

echo Vectra - Windows install
echo.

if not exist "%ZXP%" (
  echo ERROR: vectra.zxp was not found next to this script.
  echo Put install-windows.bat and vectra.zxp in the same folder.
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
  echo ERROR: could not extract vectra.zxp.
  pause
  exit /b 1
)

echo.
echo Done.
echo   1) Fully quit Illustrator if it is running.
echo   2) Reopen Illustrator.
echo   3) Window ^> Extensions ^> Vectra
echo.
pause
