param(
  [switch]$Release
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$JavaHome = "C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot"
$Gradle = Join-Path $Root ".tools\gradle-8.9\bin\gradle.bat"
$Task = if ($Release) { ":app:assembleRelease" } else { ":app:assembleDebug" }

if (-not (Test-Path $JavaHome)) {
  throw "JDK not found: $JavaHome"
}

if (-not (Test-Path $Gradle)) {
  throw "Gradle not found: $Gradle"
}

$env:JAVA_HOME = $JavaHome
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

& $Gradle -p (Join-Path $Root "android") $Task

if ($Release) {
  Write-Host "APK: $(Join-Path $Root 'android\app\build\outputs\apk\release\app-release-unsigned.apk')"
} else {
  Write-Host "APK: $(Join-Path $Root 'android\app\build\outputs\apk\debug\app-debug.apk')"
}
