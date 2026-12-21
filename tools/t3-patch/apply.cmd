@echo off
chcp 65001 >nul
title GoftarNevis - T3 Code local voice
node "%~dp0patch-t3.cjs"
echo.
echo T3 Code: Settings - Voice - "Transcribe with" - OpenAI, API key: sk-local
echo (Make sure GoftarNevis is running; it serves http://127.0.0.1:47821/v1/audio/transcriptions)
pause
