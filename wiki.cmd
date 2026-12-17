@echo off
setlocal
if /I "%~1"=="b" goto build
if /I "%~1"=="build" goto build
if /I "%~1"=="p" goto preview
if /I "%~1"=="preview" goto preview
echo .\wiki.cmd p  ^|  .\wiki.cmd b
exit /b 1
:preview
wsl.exe -d Ubuntu-Dev --cd "%~dp0." --exec bash -lc "npm run dev"
exit /b %ERRORLEVEL%
:build
wsl.exe -d Ubuntu-Dev --cd "%~dp0." --exec bash -lc "npm run build"
exit /b %ERRORLEVEL%
