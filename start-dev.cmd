@echo off
setlocal
cd /d "%~dp0"
set "PATH=D:\dev-tools\node22;D:\dev-tools\pnpm;%PATH%"
set "PNPM_HOME=D:\dev-tools\pnpm"
set "NPM_CONFIG_CACHE=D:\dev-cache\npm"
set "NPM_CONFIG_STORE_DIR=D:\dev-cache\pnpm"
set "NEXT_TELEMETRY_DISABLED=1"

echo [SiteForge v2] Provisioning default tenants and starting Multi-Tenant Control Center on http://localhost:3111 ...
call pnpm.cmd site:provision demo-industrial
call pnpm.cmd dev:platform
