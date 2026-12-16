$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = 'RappingWolf/jipsa'
$file = 'Jipsa-windows.zip'
$mode = if ($args.Count) { $args[0] } else { 'install' }
$installed = if ($mode -eq 'prepare' -and $args.Count -gt 1) { $args[1] } else { '' }
$programs = if ($env:JIPSA_APPS) { $env:JIPSA_APPS } else { Join-Path $env:LOCALAPPDATA 'Programs' }
$root = Join-Path $programs 'Jipsa'
$versions = Join-Path $root 'versions'
$current = Join-Path $versions 'current'
$launcher = Join-Path $root 'Jipsa.exe'
function Start-Jipsa {
  if (-not $env:JIPSA_APPS) {
    $dataDir = $env:JIPSA_DATA_DIR
    $runAsNode = $env:ELECTRON_RUN_AS_NODE
    try {
      $env:JIPSA_DATA_DIR = $null
      $env:ELECTRON_RUN_AS_NODE = $null
      Start-Process $launcher
    } finally {
      $env:JIPSA_DATA_DIR = $dataDir
      $env:ELECTRON_RUN_AS_NODE = $runAsNode
    }
  }
}
if ([Console]::IsErrorRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }
New-Item -ItemType Directory -Force -Path $versions | Out-Null
$tmp = Join-Path $versions ('.' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tmp | Out-Null
function Get-ReleaseFile($name) {
  if ($env:JIPSA_RELEASE) {
    $from = Join-Path $env:JIPSA_RELEASE $name
    if (-not (Test-Path $from)) { return $false }
    Copy-Item $from (Join-Path $tmp $name)
    return $true
  }
  try {
    Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$repo/releases/download/latest/$name" -OutFile (Join-Path $tmp $name)
    return $true
  } catch {
    return $false
  }
}
function Get-BuildTime([string]$Build) {
  if ($Build -cmatch '^([0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[0-9]{6})?)-[0-9a-f]{7,40}$') {
    return [long]($Matches[1].Replace('.', '').PadRight(14, '0'))
  }
}
function Test-NewerBuild($Current) {
  $currentTime = Get-BuildTime $Current
  if ($currentTime -and -not $releaseTime) { throw 'Could not verify the version in Jipsa-build.txt.' }
  return $latest -ne $Current -and (-not $currentTime -or $releaseTime -gt $currentTime)
}
function Test-CanReplaceWaitingBuild {
  if (-not (Test-Path -LiteralPath $current)) { return $true }
  $waiting = (Get-Content -Raw -LiteralPath $current).Trim()
  if (-not $waiting -or $waiting -eq $installed) { return $true }
  return Test-NewerBuild $waiting
}
try {
  $latest = 'unknown'
  if (Get-ReleaseFile 'Jipsa-build.txt') { $latest = (Get-Content (Join-Path $tmp 'Jipsa-build.txt') -Raw).Trim() }
  if ($mode -eq 'prepare') {
    $releaseTime = Get-BuildTime $latest
    if (-not (Test-NewerBuild $installed) -or -not (Test-CanReplaceWaitingBuild)) {
      Write-Output 'latest'
      return
    }
  }
  foreach ($name in @($file, 'SHA256SUMS')) {
    if (-not (Get-ReleaseFile $name)) {
      throw "Could not download $name from GitHub Releases. Check your connection and run this again."
    }
  }
  $zip = Join-Path $tmp $file
  $line = Get-Content (Join-Path $tmp 'SHA256SUMS') | Where-Object { ($_ -split '\s+')[1] -eq $file } | Select-Object -First 1
  $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($zip))).Replace('-', '')
  if (-not $line -or ($line -split '\s+')[0] -ne $hash) {
    throw "The downloaded $file does not match its SHA256SUMS checksum. Nothing was installed; run this again."
  }
  $stage = Join-Path $tmp 'app'
  Expand-Archive -LiteralPath $zip -DestinationPath $stage
  Get-ChildItem -Recurse -File -LiteralPath $stage | Unblock-File
  if (-not (Test-Path -LiteralPath (Join-Path $stage 'Jipsa.exe') -PathType Leaf)) { throw 'The download contains no Jipsa executable.' }
  $built = (Get-Content -Raw -LiteralPath (Join-Path $stage 'resources\app\package.json') | ConvertFrom-Json).jipsaBuild
  if (-not $built -or $built -ne $latest) { throw "The download is not Jipsa build $latest." }
  $target = Join-Path $versions $built
  if (-not (Test-Path -LiteralPath (Join-Path $target 'Jipsa.exe') -PathType Leaf)) {
    if (Test-Path -LiteralPath $target) { Remove-Item -Recurse -Force -LiteralPath $target }
    for ($try = 1; ; $try++) {
      try { [IO.Directory]::Move($stage, $target); break } catch { if ($try -ge 40) { throw } }
      Start-Sleep -Milliseconds 250
    }
  }
  $next = Join-Path $tmp 'current'
  [IO.File]::WriteAllText($next, $built)
  if (Test-Path -LiteralPath $current) { [IO.File]::Replace($next, $current, [NullString]::Value) } else { [IO.File]::Move($next, $current) }
  if ($mode -eq 'prepare') {
    Write-Output "ready $built"
    return
  }
  try { Copy-Item -LiteralPath (Join-Path $target 'jipsa-launcher.exe') -Destination $launcher -Force } catch {
    throw 'Quit Jipsa completely, then run this again.'
  }
  Write-Output "Installed Jipsa $built in $root."
  if (-not $env:JIPSA_APPS) {
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs') + '\Jipsa.lnk')
    $shortcut.TargetPath = $launcher
    $shortcut.Save()
  }
  Start-Jipsa
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
