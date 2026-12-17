<#
.SYNOPSIS
    Synchronisiert Framework-Dateien aus diesem Master-StudyHub in alle Kurs-StudyHubs.
.DESCRIPTION
    Findet alle Ordner mit einer hub.config.js unter den angegebenen Suchpfaden,
    vergleicht nur die Framework-Dateien per SHA-256-Hash und kopiert ausschließlich
    geänderte oder fehlende Dateien. hub.config.js und eigene Lernseiten unter pages/
    bleiben unberührt.
#>
[CmdletBinding()]
param(
    [string[]]$SearchRoots = @(
        'C:\Users\lauri\Meine Ablage\Privat\Bildungsweg\Studium\Semester 7'
    ),
    [switch]$DryRun,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$MasterRoot = $PSScriptRoot.TrimEnd('\', '/')
$FrameworkFiles = @(
    'index.html',
    'assets\hub.css',
    'assets\hub.js',
    'assets\hub-storage.js',
    'assets\hub-modules.js',
    'AGENT_LERNSEITEN.md',
    'pages\_vorlage.html'
)

Write-Host ""
Write-Host "=== StudyHub Framework-Update ===" -ForegroundColor Cyan
Write-Host "Master-Ordner: $MasterRoot"

# 1. Master-Dateien prüfen und Hashes berechnen
$MasterHashes = @{}
foreach ($relPath in $FrameworkFiles) {
    $fullMaster = Join-Path $MasterRoot $relPath
    if (-not (Test-Path -LiteralPath $fullMaster -PathType Leaf)) {
        Write-Error "Master-Datei fehlt: $fullMaster"
        exit 1
    }
    $MasterHashes[$relPath] = (Get-FileHash -LiteralPath $fullMaster -Algorithm SHA256).Hash
}

function Get-Utf8Sha256Hex {
    param([string]$Text)
    $bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($Text)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $hashBytes = $sha.ComputeHash($bytes)
        return ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToUpperInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Build-StudyHubSearchIndexJs {
    param([string]$HubDir)
    $pagesDir = Join-Path $HubDir 'pages'
    $indexMap = [ordered]@{}
    if (Test-Path -LiteralPath $pagesDir -PathType Container) {
        $htmlFiles = Get-ChildItem -LiteralPath $pagesDir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Extension -match '^\.html?$' -and $_.Name -notmatch '^_' } |
            Sort-Object FullName
        foreach ($file in $htmlFiles) {
            $rel = ($file.FullName.Substring($HubDir.Length).TrimStart('\', '/') -replace '\\', '/').ToLowerInvariant()
            $raw = [System.IO.File]::ReadAllText($file.FullName, [System.Text.UTF8Encoding]::new($false))
            $noScripts = [regex]::Replace($raw, '<(script|style|noscript)\b[^>]*>[\s\S]*?</\1>', ' ', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
            $noTags = [regex]::Replace($noScripts, '<[^>]+>', ' ')
            $decoded = [System.Net.WebUtility]::HtmlDecode($noTags)
            $clean = ([regex]::Replace($decoded, '\s+', ' ')).Trim()
            if ($clean) {
                $indexMap[$rel] = $clean
            }
        }
    }
    $json = if ($indexMap.Count -eq 0) { '{}' } else { $indexMap | ConvertTo-Json -Depth 2 -Compress }
    return "// Automatisch gepflegter Offline-Suchindex fuer Seiten in pages/`nwindow.STUDYHUB_SEARCH_INDEX = $json;`n"
}

# 2. Ziel-StudyHubs über hub.config.js suchen (Master selbst überspringen)
$HubDirs = New-Object System.Collections.Generic.List[string]
$Seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
$Seen.Add($MasterRoot) | Out-Null

foreach ($root in $SearchRoots) {
    if (-not (Test-Path -LiteralPath $root -PathType Container)) {
        Write-Warning "Suchpfad nicht gefunden: $root"
        continue
    }
    $configs = Get-ChildItem -LiteralPath $root -Recurse -Filter 'hub.config.js' -File -ErrorAction SilentlyContinue
    foreach ($cfg in $configs) {
        $dir = $cfg.DirectoryName.TrimEnd('\', '/')
        if ($Seen.Add($dir)) {
            $HubDirs.Add($dir)
        }
    }
}

if ($HubDirs.Count -eq 0) {
    Write-Host "Keine Ziel-StudyHubs unter den Suchpfaden gefunden." -ForegroundColor Yellow
    exit 0
}

Write-Host ("Gefundene Kurs-StudyHubs: " + $HubDirs.Count)
Write-Host ""

# 3. Änderungen pro StudyHub ermitteln
$PendingByHub = @()
$TotalPendingFiles = 0

foreach ($hubDir in $HubDirs) {
    $changes = @()
    foreach ($relPath in $FrameworkFiles) {
        $targetPath = Join-Path $hubDir $relPath
        if (-not (Test-Path -LiteralPath $targetPath -PathType Leaf)) {
            $changes += [PSCustomObject]@{
                RelPath = $relPath
                Status  = 'NEU'
            }
        } else {
            $targetHash = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash
            if ($targetHash -ne $MasterHashes[$relPath]) {
                $changes += [PSCustomObject]@{
                    RelPath = $relPath
                    Status  = 'GEÄNDERT'
                }
            }
        }
    }

    $generatedSearchJs = Build-StudyHubSearchIndexJs -HubDir $hubDir
    $searchRelPath = 'pages\search-index.js'
    $searchTargetPath = Join-Path $hubDir $searchRelPath
    if (-not (Test-Path -LiteralPath $searchTargetPath -PathType Leaf)) {
        $changes += [PSCustomObject]@{
            RelPath       = $searchRelPath
            Status        = 'NEU'
            InlineContent = $generatedSearchJs
        }
    } else {
        $existingSearchHash = (Get-FileHash -LiteralPath $searchTargetPath -Algorithm SHA256).Hash
        $newSearchHash = Get-Utf8Sha256Hex -Text $generatedSearchJs
        if ($existingSearchHash -ne $newSearchHash) {
            $changes += [PSCustomObject]@{
                RelPath       = $searchRelPath
                Status        = 'GEÄNDERT'
                InlineContent = $generatedSearchJs
            }
        }
    }

    if ($changes.Count -eq 0) {
        Write-Host "[OK] $hubDir" -ForegroundColor Green
        Write-Host "     Bereits aktuell."
    } else {
        Write-Host "[UPDATE] $hubDir" -ForegroundColor Yellow
        foreach ($c in $changes) {
            Write-Host ("     - [{0}] {1}" -f $c.Status, $c.RelPath)
        }
        $PendingByHub += [PSCustomObject]@{
            HubDir  = $hubDir
            Changes = $changes
        }
        $TotalPendingFiles += $changes.Count
    }
}

Write-Host ""

if ($TotalPendingFiles -eq 0) {
    Write-Host "Alle StudyHubs sind bereits auf dem neuesten Stand." -ForegroundColor Green
    exit 0
}

if ($DryRun) {
    Write-Host ("DryRun aktiv: {0} Datei(en) in {1} StudyHub(s) würden aktualisiert. Es wurde nichts geändert." -f $TotalPendingFiles, $PendingByHub.Count) -ForegroundColor Cyan
    exit 0
}

if (-not $Force) {
    $answer = Read-Host "Änderungen in die oben genannten StudyHubs kopieren? (J/N)"
    if ($answer -notmatch '^(j|ja|y|yes)$') {
        Write-Host "Abgebrochen. Es wurden keine Dateien verändert." -ForegroundColor Yellow
        exit 0
    }
}

# 4. Nur geänderte oder fehlende Framework-Dateien kopieren
$CopiedCount = 0
foreach ($item in $PendingByHub) {
    foreach ($c in $item.Changes) {
        $dst = Join-Path $item.HubDir $c.RelPath
        $dstParent = Split-Path -Path $dst -Parent
        if (-not (Test-Path -LiteralPath $dstParent -PathType Container)) {
            New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
        }
        if ($null -ne $c.InlineContent) {
            [System.IO.File]::WriteAllText($dst, $c.InlineContent, [System.Text.UTF8Encoding]::new($false))
        } else {
            $src = Join-Path $MasterRoot $c.RelPath
            Copy-Item -LiteralPath $src -Destination $dst -Force
        }
        $CopiedCount++
    }
}

Write-Host ""
Write-Host ("Fertig: {0} Datei(en) in {1} StudyHub(s) aktualisiert." -f $CopiedCount, $PendingByHub.Count) -ForegroundColor Green
exit 0
