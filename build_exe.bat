@echo off
rem ===========================================================================
rem  Mansion Horror - Windows packaging script
rem ---------------------------------------------------------------------------
rem  Produces a self-contained, double-clickable build:
rem
rem      dist\MansionHorror\MansionHorror.exe
rem
rem  The folder around the .exe contains a private Java runtime, so the player
rem  needs no Java installed at all - copy the whole folder to any Windows 10/11
rem  machine and run it.
rem
rem  Usage:
rem      build_exe.bat              portable app-image (default)
rem      build_exe.bat installer    MSI installer with Start-menu shortcut
rem
rem  Requirements on the BUILD machine:
rem      * JDK 21 or newer (jpackage lives in the JDK, not the JRE)
rem      * an internet connection for the first Gradle dependency download
rem ===========================================================================

setlocal enableextensions enabledelayedexpansion
cd /d "%~dp0"

set "APP_NAME=MansionHorror"
set "APP_TITLE=Mansion Horror"
set "MAIN_CLASS=com.mansionhorror.Main"
set "FAT_JAR=MansionHorror-all.jar"
set "DIST_DIR=dist"

echo.
echo ============================================================
echo   %APP_TITLE% - packaging
echo ============================================================
echo.

rem --------------------------------------------------------------- toolchecks
where java >nul 2>nul
if errorlevel 1 (
    echo [ERROR] java.exe was not found on PATH.
    echo         Install a JDK 21 or newer from https://adoptium.net and make
    echo         sure JAVA_HOME\bin is on the PATH, then run this script again.
    goto :fail
)

where jpackage >nul 2>nul
if errorlevel 1 (
    echo [ERROR] jpackage was not found on PATH.
    echo         jpackage ships with the JDK, not with a JRE. Point PATH at a
    echo         full JDK 21+ installation and try again.
    goto :fail
)

for /f "tokens=3" %%v in ('java -version 2^>^&1 ^| findstr /i "version"') do set "JAVA_VER=%%v"
echo [info] Java detected: !JAVA_VER!
echo.

rem ------------------------------------------------------------------- compile
echo [1/3] Compiling and building the fat JAR...
call gradlew.bat --no-daemon clean shadowJar
if errorlevel 1 (
    echo [ERROR] Gradle build failed. Read the output above for the cause.
    goto :fail
)

if not exist "build\libs\%FAT_JAR%" (
    echo [ERROR] build\libs\%FAT_JAR% is missing after the build.
    goto :fail
)
echo [ok]  build\libs\%FAT_JAR%
echo.

rem ------------------------------------------------------------------ package
if /i "%~1"=="installer" goto :installer

echo [2/3] Creating the portable application image...
if exist "%DIST_DIR%" rmdir /s /q "%DIST_DIR%"

jpackage ^
    --type app-image ^
    --name "%APP_NAME%" ^
    --app-version 1.0.0 ^
    --vendor "Mansion Horror" ^
    --description "A first-person psychological survival-horror game" ^
    --input build\libs ^
    --main-jar "%FAT_JAR%" ^
    --main-class "%MAIN_CLASS%" ^
    --dest "%DIST_DIR%" ^
    --java-options "-Xms512m" ^
    --java-options "-Xmx2g" ^
    --java-options "-Dfile.encoding=UTF-8" ^
    --java-options "-Dsun.java2d.d3d=false"

if errorlevel 1 (
    echo [ERROR] jpackage failed - see the messages above.
    goto :fail
)

call :copy_config "%DIST_DIR%\%APP_NAME%"

echo.
echo ============================================================
echo   Done.
echo   Run:  %DIST_DIR%\%APP_NAME%\%APP_NAME%.exe
echo.
echo   The whole folder "%DIST_DIR%\%APP_NAME%" is portable: zip it
echo   and any Windows 10/11 machine can run it without Java.
echo ============================================================
goto :eof

:installer
echo [2/3] Creating an MSI installer...
if exist "%DIST_DIR%" rmdir /s /q "%DIST_DIR%"

jpackage ^
    --type msi ^
    --name "%APP_NAME%" ^
    --app-version 1.0.0 ^
    --vendor "Mansion Horror" ^
    --description "A first-person psychological survival-horror game" ^
    --input build\libs ^
    --main-jar "%FAT_JAR%" ^
    --main-class "%MAIN_CLASS%" ^
    --dest "%DIST_DIR%" ^
    --win-dir-chooser ^
    --win-menu ^
    --win-shortcut ^
    --java-options "-Xms512m" ^
    --java-options "-Xmx2g" ^
    --java-options "-Dfile.encoding=UTF-8"

if errorlevel 1 (
    echo [ERROR] jpackage failed - MSI creation needs the WiX Toolset 3.x
    echo         on PATH ^(https://github.com/wixtoolset^).
    goto :fail
)

echo.
echo   Done: %DIST_DIR%\%APP_NAME%-1.0.0.msi
goto :eof

rem ------------------------------------------------------------------- helpers
:copy_config
rem Drop a ready-to-edit config file next to the executable so the player can
rem paste a Sketchfab token. The game runs fine without one.
if exist "%~1" (
    if not exist "%~1\config.properties" (
        if exist "config.properties.example" (
            copy /y "config.properties.example" "%~1\config.properties" >nul
            echo [ok]  wrote %~1\config.properties ^(Sketchfab token is optional^)
        )
    )
)
goto :eof

:fail
echo.
echo Packaging aborted.
endlocal
exit /b 1
