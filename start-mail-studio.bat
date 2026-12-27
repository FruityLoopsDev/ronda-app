@echo off
cd /d "%~dp0ronda-mail-studio"
if not exist "package.json" (
  echo [ERROR] No se encontro package.json en %cd%
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Instalando dependencias de RONDA Mail Studio...
  call npm install
)
echo Iniciando RONDA Mail Studio...
call npm run dev
pause
