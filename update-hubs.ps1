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
    'pages\_vorlage.html',
    'pages\_mindmap.html',
    'pages\_dokumente.html',
    'pages\_plot-vergleich.html',
    'pages\_page-editor.html'
)

$VendorRoot = Join-Path $MasterRoot 'assets\vendor'
if (Test-Path -LiteralPath $VendorRoot -PathType Container) {
    $VendorFiles = Get-ChildItem -LiteralPath $VendorRoot -Recurse -File | Sort-Object FullName
    foreach ($vf in $VendorFiles) {
        $FrameworkFiles += $vf.FullName.Substring($MasterRoot.Length).TrimStart('\', '/')
    }
}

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

function Get-SearchAddonScript {
    return @'
  <script>
    /* studyhub:search-addon */
    (function () {
      if (window.__studyhubSearchAddon) return;
      window.__studyhubSearchAddon = true;
      var hits = [], hitIdx = -1, lastQuery = null;
      function ensureStyle() {
        if (document.getElementById("studyhub-search-style")) return;
        var st = document.createElement("style");
        st.id = "studyhub-search-style";
        st.textContent =
          "mark.studyhub-hit{background:#fde047;color:#1a1c1e;padding:0 2px;border-radius:3px;}" +
          "mark.studyhub-hit.is-current{background:#fb923c;color:#111;outline:2px solid #ea580c;}" +
          "[data-theme='dark'] mark.studyhub-hit{background:#854d0e;color:#fef9c3;}" +
          "[data-theme='dark'] mark.studyhub-hit.is-current{background:#ea580c;color:#fff;outline:2px solid #fdba74;}";
        (document.head || document.documentElement).appendChild(st);
      }
      function clearHits() {
        var marks = document.querySelectorAll("mark.studyhub-hit"), parents = [];
        for (var i = 0; i < marks.length; i++) {
          var p = marks[i].parentNode; if (!p) continue;
          p.replaceChild(document.createTextNode(marks[i].textContent || ""), marks[i]);
          if (parents.indexOf(p) === -1) parents.push(p);
        }
        for (var j = 0; j < parents.length; j++) { try { parents[j].normalize(); } catch (_e) {} }
        hits = []; hitIdx = -1;
      }
      function postMatches(ch) {
        if (!window.parent || window.parent === window) return;
        try { window.parent.postMessage({ channel: ch || "studyhub", type: "search:matches", count: hits.length, index: hitIdx }, "*"); } catch (_e) {}
      }
      function jumpHit(idx, ch) {
        if (!hits.length) { hitIdx = -1; postMatches(ch); return; }
        for (var i = 0; i < hits.length; i++) hits[i].classList.remove("is-current");
        hitIdx = ((idx % hits.length) + hits.length) % hits.length;
        var t = hits[hitIdx]; t.classList.add("is-current");
        var p = t.parentElement;
        while (p) { if (p.tagName === "DETAILS" && !p.open) p.open = true; p = p.parentElement; }
        try { t.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_e) { t.scrollIntoView(true); }
        postMatches(ch);
      }
      function highlight(query, ch) {
        var trimmed = String(query || "").trim();
        if (trimmed === lastQuery && (trimmed !== "" || hits.length === 0)) { postMatches(ch); return; }
        clearHits();
        lastQuery = trimmed;
        if (!trimmed || !document.body) { postMatches(ch); return; }
        ensureStyle();
        var raw = trimmed.split(/\s+/).filter(Boolean), uniq = [];
        for (var i = 0; i < raw.length; i++) {
          var low = raw[i].toLowerCase(), dup = false;
          for (var u = 0; u < uniq.length; u++) { if (uniq[u].toLowerCase() === low) { dup = true; break; } }
          if (!dup) uniq.push(raw[i]);
        }
        uniq.sort(function (a, b) { return b.length - a.length; });
        var pat = uniq.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|");
        if (!pat) { postMatches(ch); return; }
        var rx = new RegExp("(" + pat + ")", "gi");
        var nodes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false), n;
        while ((n = w.nextNode())) {
          if (!n.nodeValue || !n.nodeValue.trim()) continue;
          var el = n.parentElement, skip = false;
          while (el && el !== document.body) {
            var tag = el.tagName ? el.tagName.toUpperCase() : "";
            if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT" || tag === "OPTION" || tag === "SVG" || (el.namespaceURI && el.namespaceURI.indexOf("svg") !== -1) || (el.classList && el.classList.contains("toc-side"))) { skip = true; break; }
            el = el.parentElement;
          }
          if (!skip && rx.test(n.nodeValue)) nodes.push(n);
          rx.lastIndex = 0;
        }
        for (var k = 0; k < nodes.length; k++) {
          var tn = nodes[k], txt = tn.nodeValue, par = tn.parentNode; if (!par) continue;
          var frag = document.createDocumentFragment(), last = 0, m; rx.lastIndex = 0;
          while ((m = rx.exec(txt)) !== null) {
            if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
            var mk = document.createElement("mark"); mk.className = "studyhub-hit"; mk.textContent = m[0];
            frag.appendChild(mk); hits.push(mk); last = rx.lastIndex;
          }
          if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
          par.replaceChild(frag, tn);
        }
        jumpHit(0, ch);
      }
      window.addEventListener("message", function (e) {
        var msg = e && e.data;
        if (!msg || (msg.channel !== "studyhub" && msg.channel !== "lernhub")) return;
        if (msg.type === "search:highlight") highlight(msg.query, msg.channel);
        else if (msg.type === "search:step" && hits.length) jumpHit(hitIdx + (Number(msg.delta) || 1), msg.channel);
      });
    })();
  </script>
'@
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

    $pagesSubDir = Join-Path $hubDir 'pages'
    if (Test-Path -LiteralPath $pagesSubDir -PathType Container) {
        $addonBlock = Get-SearchAddonScript
        $pageFiles = Get-ChildItem -LiteralPath $pagesSubDir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Extension -match '^\.html?$' -and $_.Name -notmatch '^_' }
        foreach ($pf in $pageFiles) {
            $rawPage = [System.IO.File]::ReadAllText($pf.FullName, [System.Text.UTF8Encoding]::new($false))
            if ($rawPage.IndexOf('search:highlight', [System.StringComparison]::Ordinal) -eq -1) {
                $bodyCloseIdx = $rawPage.LastIndexOf('</body>', [System.StringComparison]::OrdinalIgnoreCase)
                $patchedPage = if ($bodyCloseIdx -ge 0) {
                    $rawPage.Insert($bodyCloseIdx, $addonBlock + "`n")
                } else {
                    $rawPage + "`n" + $addonBlock + "`n"
                }
                $relPage = $pf.FullName.Substring($hubDir.Length).TrimStart('\', '/')
                $changes += [PSCustomObject]@{
                    RelPath       = $relPage
                    Status        = 'PATCH'
                    InlineContent = $patchedPage
                }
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
