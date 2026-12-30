@echo off
title Pinggy Public Tunnel
setlocal

set "PORT=%~1"
if "%PORT%"=="" set /p "PORT=Nhap port can public (Enter = 3000): "
if "%PORT%"=="" set "PORT=3000"

echo(%PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 (
  echo [LOI] Port khong hop le: %PORT%
  pause
  exit /b 1
)
if %PORT% LSS 1 (
  echo [LOI] Port phai tu 1 den 65535.
  pause
  exit /b 1
)
if %PORT% GTR 65535 (
  echo [LOI] Port phai tu 1 den 65535.
  pause
  exit /b 1
)

echo Dang mo Pinggy tunnel cho http://localhost:%PORT% ...
echo (Nhan Ctrl+C de dung. Ban free het han sau 60 phut.)
echo.

ssh -p 443 -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 -T -R0:localhost:%PORT% a.pinggy.io

echo.
pause
