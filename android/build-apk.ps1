# Builds a signed Otter Waiter APK (Trusted Web Activity) for a deployed Otter domain.
#
#   powershell -ExecutionPolicy Bypass -File android\build-apk.ps1 -Domain otter.your-name.workers.dev
#
# Needs: Node, JDK 17 (JAVA_HOME), Android SDK with build-tools 36.1.0, and the signing key in
# %USERPROFILE%\.otter\ (otter-waiter.keystore + keystore.properties). The key never goes in the repo.
# Runs Gradle, zipalign and apksigner directly, because "bubblewrap build" fails on paths with spaces.

param(
  [Parameter(Mandatory = $true)][string]$Domain,
  [string]$AssetBase = ''
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$buildTools = Join-Path $sdk 'build-tools\36.1.0'
$keyDir = Join-Path $env:USERPROFILE '.otter'
$keystore = Join-Path $keyDir 'otter-waiter.keystore'
$out = Join-Path $here 'otter-waiter.apk'

if (-not (Test-Path $keystore)) { throw "Signing key not found at $keystore" }
if (-not (Test-Path $buildTools)) { throw "Android build-tools 36.1.0 not found at $buildTools" }

# 1. Point the project at the domain and regenerate it (icons and web manifest come from the site).
Push-Location $here
try {
  if ($AssetBase) { node set-host.mjs $Domain $AssetBase } else { node set-host.mjs $Domain }
  if ($LASTEXITCODE -ne 0) { throw 'set-host failed' }
  npx -y @bubblewrap/cli@1.28.0 update --skipVersionUpgrade
  if ($LASTEXITCODE -ne 0) { throw 'bubblewrap update failed' }

  # 2. Gradle release build (unsigned).
  $env:ANDROID_HOME = $sdk
  $env:JAVA_HOME = $env:JAVA_HOME.TrimEnd('\')
  & .\gradlew.bat assembleRelease --no-daemon --console=plain
  if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }

  # 3. Align and sign. The password goes through an environment variable, never the command line.
  $props = Get-Content (Join-Path $keyDir 'keystore.properties')
  $env:OTTER_KS_PW = ($props | Where-Object { $_ -like 'password=*' }).Substring(9)
  $aligned = Join-Path $here 'app-release-aligned.apk'
  & (Join-Path $buildTools 'zipalign.exe') -f -p 4 'app\build\outputs\apk\release\app-release-unsigned.apk' $aligned
  & (Join-Path $buildTools 'apksigner.bat') sign --ks $keystore --ks-key-alias otter-waiter --ks-pass env:OTTER_KS_PW --key-pass env:OTTER_KS_PW --out $out $aligned
  if ($LASTEXITCODE -ne 0) { throw 'Signing failed' }
  Remove-Item $aligned

  # 4. Verify.
  & (Join-Path $buildTools 'apksigner.bat') verify $out
  if ($LASTEXITCODE -ne 0) { throw 'Signature check failed' }
  Write-Host "Built $out for https://$Domain/w/"
}
finally {
  Remove-Item Env:OTTER_KS_PW -ErrorAction SilentlyContinue
  Pop-Location
}
