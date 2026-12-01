@echo off
rem Double-click to start Dayfold in the background and open it.
node "%~dp0scripts\dayfold.mjs" start
if errorlevel 1 pause
