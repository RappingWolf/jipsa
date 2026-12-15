$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = 'RappingWolf/jipsa'
$file = 'Jipsa-windows.zip'
$mode = if ($args.Count) { $args[0] } else { 'install' }
$installed = if ($mode -eq 'prepare' -and $args.Count -gt 1) { $args[1] } else { '' }
$programs = if ($env:JIPSA_APPS) { $env:JIPSA_APPS } else { Join-Path $env:LOCALAPPDATA 'Programs' }
$target = Join-Path $programs 'Jipsa'
$pending = Join-Path $programs '.Jipsa.ready'
$previous = Join-Path $programs '.Jipsa.previous'
$failed = Join-Path $programs '.Jipsa.update-failed'
function Test-Running {
  [bool](Get-Process -Name Jipsa -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path.StartsWith($target + '\') -or $_.Path.StartsWith($previous + '\')) })
}
function Move-ClaimedBuilds {
  Get-ChildItem -LiteralPath $programs -Directory -Force |
    Where-Object { $_.Name -cmatch '^\.Jipsa\.ready\.[0-9]+$' -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
    ForEach-Object { [IO.Directory]::Move($_.FullName, (Join-Path $tmp $_.Name)) }
}
function Switch-Version($from) {
  $replaced = Join-Path $programs ('.Jipsa.replaced.' + $PID)
  if (Test-Path $target) { Move-Item $target $replaced }
  try { Move-Item $from $target } catch {
    if (Test-Path $replaced) { Move-Item $replaced $target }
    throw
  }
  if (Test-Path $replaced) {
    if (Test-Path $previous) { Remove-Item -Recurse -Force $previous }
    Move-Item $replaced $previous
  }
  if ($mode -eq 'install' -and (Test-Path -LiteralPath $pending)) { [IO.Directory]::Move($pending, (Join-Path $tmp 'older')) }
  if ($mode -eq 'install') { Move-ClaimedBuilds }
  Remove-Item -LiteralPath $failed -Force -ErrorAction SilentlyContinue
  Write-Output "Installed $target. The previous version, if any, is kept at $previous."
  if (-not $env:JIPSA_APPS) {
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs') + '\Jipsa.lnk')
    $shortcut.TargetPath = Join-Path $target 'Jipsa.exe'
    $shortcut.Save()
  }
  Start-Jipsa
}
function Start-Jipsa {
  if (-not $env:JIPSA_APPS) {
    $dataDir = $env:JIPSA_DATA_DIR
    $runAsNode = $env:ELECTRON_RUN_AS_NODE
    try {
      $env:JIPSA_DATA_DIR = $null
      $env:ELECTRON_RUN_AS_NODE = $null
      Start-Process (Join-Path $target 'Jipsa.exe')
    } finally {
      $env:JIPSA_DATA_DIR = $dataDir
      $env:ELECTRON_RUN_AS_NODE = $runAsNode
    }
  }
}
if ($mode -eq 'finish') {
  while (Test-Running) { Start-Sleep -Milliseconds 100 }
  $claimed = $pending + '.' + $(if ($args.Count -gt 1) { $args[1] } else { $PID })
  if ($args.Count -lt 2) {
    try { [IO.Directory]::Move($pending, $claimed) } catch { return }
  }
  if (-not (Test-Path -LiteralPath $claimed -PathType Container)) { throw 'Waiting build is missing.' }
  try { Switch-Version $claimed } catch {
    if ((Test-Path -LiteralPath $claimed) -and -not (Test-Path -LiteralPath $pending)) { [IO.Directory]::Move($claimed, $pending) }
    if (-not (Test-Path -LiteralPath $failed)) {
      New-Item -ItemType File -Force -Path $failed | Out-Null
      Start-Jipsa
    }
    throw
  }
  return
}
if ([Console]::IsErrorRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }
if ($mode -eq 'install' -and (Test-Running)) {
  throw 'Quit Jipsa completely, then run this again. A running app is never replaced.'
}
New-Item -ItemType Directory -Force -Path $programs | Out-Null
$tmp = Join-Path $programs ('.Jipsa.installing.' + [guid]::NewGuid())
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
function Get-BundleBuild($Folder) {
  (Get-Content -LiteralPath (Join-Path $Folder 'resources\app\package.json') -Raw | ConvertFrom-Json).jipsaBuild
}
function Test-NewerBuild($Current) {
  $currentTime = Get-BuildTime $Current
  if ($currentTime -and -not $releaseTime) { throw 'Could not verify the version in Jipsa-build.txt.' }
  return $latest -ne $Current -and (-not $currentTime -or $releaseTime -gt $currentTime)
}
function Test-CanReplaceWaitingBuild {
  if (-not (Test-Path -LiteralPath $pending)) { return $true }
  $waiting = Get-BundleBuild $pending
  if (-not $waiting) { throw 'Could not verify the waiting build.' }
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
  if ($mode -eq 'prepare') {
    if ($releaseTime -and (Get-BundleBuild $stage) -ne $latest) { throw 'The downloaded build does not match Jipsa-build.txt.' }
    if (-not (Test-CanReplaceWaitingBuild)) {
      Write-Output 'latest'
      return
    }
    $older = Join-Path $tmp 'older'
    if (Test-Path -LiteralPath $pending) { [IO.Directory]::Move($pending, $older) }
    try { [IO.Directory]::Move($stage, $pending) } catch {
      if ((Test-Path -LiteralPath $older) -and -not (Test-Path -LiteralPath $pending)) { [IO.Directory]::Move($older, $pending) }
      throw
    }
    Move-ClaimedBuilds
    Write-Output "ready $latest"
    return
  }
  if ($mode -eq 'install' -and (Test-Running)) {
    throw 'Quit Jipsa completely, then run this again. A running app is never replaced.'
  }
  Switch-Version $stage
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
