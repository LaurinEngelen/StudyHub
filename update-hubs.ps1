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
    'assets\hub-progress.css',
    'assets\hub-progress.js',
    'assets\hub-editor.css',
    'assets\hub-editor.js',
    'assets\studyhub-editor-agent.js',
    'assets\hub.js',
    'assets\hub-storage.js',
    'assets\hub-modules.js',
    'AGENT_LERNSEITEN.md',
    'tools\editor_einbinden.py',
    'pages\_vorlage.html',
    'pages\_mindmap.html',
    'pages\_dokumente.html',
    'pages\_plot-vergleich.html',
    'pages\_page-editor.html',
    'pages\_abfrage-trainer.html'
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

function Build-CourseTrainerHtml {
    param(
        [string]$MasterTrainerPath,
        [string]$HubDir,
        [string]$TargetPath
    )
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    $masterText = [System.IO.File]::ReadAllText($MasterTrainerPath, $utf8NoBom)
    $startMarker = '/* ######################## KURSDATEN'
    $endMarker = "`n    var WD"

    $mStart = $masterText.IndexOf($startMarker, [System.StringComparison]::Ordinal)
    $mEnd = if ($mStart -ge 0) { $masterText.IndexOf($endMarker, $mStart, [System.StringComparison]::Ordinal) } else { -1 }
    if ($mStart -lt 0 -or $mEnd -lt 0) {
        return $null
    }

    $courseSource = $null
    $fallbackPath = Join-Path $HubDir 'pages\abfrage-trainer.html'
    foreach ($candidate in @($fallbackPath, $TargetPath)) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $candText = [System.IO.File]::ReadAllText($candidate, $utf8NoBom)
            $cStart = $candText.IndexOf($startMarker, [System.StringComparison]::Ordinal)
            $cEnd = if ($cStart -ge 0) { $candText.IndexOf($endMarker, $cStart, [System.StringComparison]::Ordinal) } else { -1 }
            if ($cStart -ge 0 -and $cEnd -gt $cStart) {
                $courseSource = $candText.Substring($cStart, $cEnd - $cStart)
                break
            }
        }
    }

    if ($null -eq $courseSource) {
        return $null
    }
    return $masterText.Substring(0, $mStart) + $courseSource + $masterText.Substring($mEnd)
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

function Convert-DocxToHtmlAndText {
    param([string]$FilePath)
    $result = @{ Html = ''; Text = '' }
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
        $zip = [System.IO.Compression.ZipFile]::OpenRead($FilePath)
        try {
            $entry = $zip.GetEntry('word/document.xml')
            if (-not $entry) { return $result }
            $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.UTF8Encoding]::new($false))
            try { $xmlStr = $sr.ReadToEnd() } finally { $sr.Dispose() }
        } finally {
            $zip.Dispose()
        }

        [xml]$xml = $xmlStr
        $ns = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
        $ns.AddNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main')
        $body = $xml.SelectSingleNode('//w:body', $ns)
        if (-not $body) { return $result }

        $blocks = New-Object System.Collections.Generic.List[string]
        $plainParts = New-Object System.Collections.Generic.List[string]
        $inList = $false

        $renderPara = {
            param($pNode)
            $pPr = $pNode.SelectSingleNode('w:pPr', $ns)
            $styleNode = if ($pPr) { $pPr.SelectSingleNode('w:pStyle', $ns) } else { $null }
            $styleVal = if ($styleNode) { $styleNode.GetAttribute('val', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main') } else { '' }
            $isList = ($null -ne $pPr) -and ($null -ne $pPr.SelectSingleNode('w:numPr', $ns))

            $runs = $pNode.SelectNodes('.//w:r', $ns)
            $sb = New-Object System.Text.StringBuilder
            $psb = New-Object System.Text.StringBuilder
            foreach ($r in $runs) {
                $rPr = $r.SelectSingleNode('w:rPr', $ns)
                $b = ($null -ne $rPr) -and ($null -ne $rPr.SelectSingleNode('w:b[not(@w:val="0" or @w:val="false")]', $ns))
                $it = ($null -ne $rPr) -and ($null -ne $rPr.SelectSingleNode('w:i[not(@w:val="0" or @w:val="false")]', $ns))
                $txtBuf = New-Object System.Text.StringBuilder
                foreach ($ch in $r.ChildNodes) {
                    if ($ch.LocalName -eq 't') { [void]$txtBuf.Append($ch.InnerText) }
                    elseif ($ch.LocalName -eq 'tab') { [void]$txtBuf.Append('    ') }
                    elseif ($ch.LocalName -eq 'br' -or $ch.LocalName -eq 'cr') { [void]$txtBuf.Append("`n") }
                }
                $rawT = $txtBuf.ToString()
                if (-not $rawT) { continue }
                [void]$psb.Append($rawT)
                $enc = [System.Net.WebUtility]::HtmlEncode($rawT) -replace "`n", '<br>'
                if ($b) { $enc = "<strong>$enc</strong>" }
                if ($it) { $enc = "<em>$enc</em>" }
                [void]$sb.Append($enc)
            }
            $inner = $sb.ToString().Trim()
            if (-not $inner) { return $null }
            $tag = 'p'
            if ($styleVal -match '^(?:Heading|Überschrift|berschrift)\s*([1-6])$') { $tag = 'h' + $Matches[1] }
            elseif ($styleVal -match '^Title$') { $tag = 'h1' }
            elseif ($styleVal -match '^Subtitle$') { $tag = 'h2' }
            elseif ($isList) { $tag = 'li' }
            return @{ Tag = $tag; Html = "<$tag>$inner</$tag>"; Plain = $psb.ToString().Trim() }
        }

        foreach ($node in $body.ChildNodes) {
            if ($node.LocalName -eq 'p') {
                $p = & $renderPara $node
                if (-not $p) { continue }
                if ($p.Plain) { $plainParts.Add($p.Plain) | Out-Null }
                if ($p.Tag -eq 'li') {
                    if (-not $inList) { $blocks.Add('<ul>') | Out-Null; $inList = $true }
                    $blocks.Add($p.Html) | Out-Null
                } else {
                    if ($inList) { $blocks.Add('</ul>') | Out-Null; $inList = $false }
                    $blocks.Add($p.Html) | Out-Null
                }
            } elseif ($node.LocalName -eq 'tbl') {
                if ($inList) { $blocks.Add('</ul>') | Out-Null; $inList = $false }
                $rows = New-Object System.Collections.Generic.List[string]
                $rIdx = 0
                foreach ($tr in $node.SelectNodes('w:tr', $ns)) {
                    $cells = New-Object System.Collections.Generic.List[string]
                    $cTag = if ($rIdx -eq 0) { 'th' } else { 'td' }
                    foreach ($tc in $tr.SelectNodes('w:tc', $ns)) {
                        $cParts = New-Object System.Collections.Generic.List[string]
                        foreach ($cp in $tc.SelectNodes('w:p', $ns)) {
                            $rp = & $renderPara $cp
                            if ($rp) {
                                $cParts.Add($rp.Html) | Out-Null
                                if ($rp.Plain) { $plainParts.Add($rp.Plain) | Out-Null }
                            }
                        }
                        $cells.Add("<$cTag>" + ($cParts -join '') + "</$cTag>") | Out-Null
                    }
                    if ($cells.Count -gt 0) { $rows.Add('<tr>' + ($cells -join '') + '</tr>') | Out-Null; $rIdx++ }
                }
                if ($rows.Count -gt 0) { $blocks.Add('<div class="table-wrap"><table>' + ($rows -join '') + '</table></div>') | Out-Null }
            }
        }
        if ($inList) { $blocks.Add('</ul>') | Out-Null }
        $result.Html = ($blocks -join "`n")
        $result.Text = ($plainParts -join ' ')
    } catch {}
    return $result
}

function Convert-XlsxToHtmlAndText {
    param([string]$FilePath)
    $result = @{ Html = ''; Text = '' }
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
        $zip = [System.IO.Compression.ZipFile]::OpenRead($FilePath)
        try {
            $readEntry = {
                param($name)
                $e = $zip.GetEntry($name)
                if (-not $e) { return '' }
                $sr = New-Object System.IO.StreamReader($e.Open(), [System.Text.UTF8Encoding]::new($false))
                try { return $sr.ReadToEnd() } finally { $sr.Dispose() }
            }
            $wbXml = & $readEntry 'xl/workbook.xml'
            $ssXml = & $readEntry 'xl/sharedStrings.xml'
            $sheetEntries = @($zip.Entries | Where-Object { $_.FullName -match '^xl/worksheets/sheet(\d+)\.xml$' } |
                Sort-Object { [int]([regex]::Match($_.FullName, 'sheet(\d+)').Groups[1].Value) })
            if ($sheetEntries.Count -eq 0) { return $result }

            $sheetNames = @()
            if ($wbXml) {
                [xml]$wb = $wbXml
                foreach ($s in $wb.GetElementsByTagName('sheet')) { $sheetNames += $s.GetAttribute('name') }
            }
            $shared = @()
            if ($ssXml) {
                [xml]$ss = $ssXml
                foreach ($si in $ss.GetElementsByTagName('si')) { $shared += $si.InnerText }
            }

            $htmlParts = New-Object System.Collections.Generic.List[string]
            $textParts = New-Object System.Collections.Generic.List[string]
            $maxRows = 400
            for ($idx = 0; $idx -lt $sheetEntries.Count; $idx++) {
                $sXml = & $readEntry $sheetEntries[$idx].FullName
                if (-not $sXml) { continue }
                [xml]$sDoc = $sXml
                $rowNodes = $sDoc.GetElementsByTagName('row')
                $rows = New-Object System.Collections.Generic.List[object]
                $maxCols = 0
                foreach ($rn in $rowNodes) {
                    if ($rows.Count -ge $maxRows) { break }
                    $rowMap = @{}
                    $colCursor = 0
                    foreach ($cn in $rn.GetElementsByTagName('c')) {
                        $ref = $cn.GetAttribute('r')
                        $colIdx = $colCursor
                        if ($ref -match '^([A-Za-z]+)') {
                            $letters = $Matches[1].ToUpperInvariant()
                            $ci = 0
                            for ($li = 0; $li -lt $letters.Length; $li++) { $ci = $ci * 26 + ([int][char]$letters[$li] - 64) }
                            $colIdx = $ci - 1
                        }
                        $colCursor = $colIdx + 1
                        $t = $cn.GetAttribute('t')
                        $val = ''
                        if ($t -eq 'inlineStr') { $val = $cn.InnerText }
                        else {
                            $vNode = $cn.SelectSingleNode('*[local-name()="v"]')
                            $rawV = if ($vNode) { $vNode.InnerText } else { '' }
                            if ($t -eq 's' -and $rawV -match '^\d+$') { $val = $shared[[int]$rawV] }
                            elseif ($t -eq 'b') { $val = if ($rawV -eq '1') { 'WAHR' } else { 'FALSCH' } }
                            else { $val = $rawV }
                        }
                        if ($val) {
                            $rowMap[$colIdx] = $val
                            if (($colIdx + 1) -gt $maxCols) { $maxCols = $colIdx + 1 }
                        }
                    }
                    if ($rowMap.Count -gt 0) { $rows.Add($rowMap) | Out-Null }
                }
                $sTitle = if ($idx -lt $sheetNames.Count -and $sheetNames[$idx]) { $sheetNames[$idx] } else { "Tabelle $($idx + 1)" }
                $htmlParts.Add('<h2>' + [System.Net.WebUtility]::HtmlEncode($sTitle) + '</h2>') | Out-Null
                if ($rows.Count -eq 0 -or $maxCols -eq 0) {
                    $htmlParts.Add('<p><em>Leeres Tabellenblatt.</em></p>') | Out-Null
                    continue
                }
                $trs = New-Object System.Collections.Generic.List[string]
                for ($r = 0; $r -lt $rows.Count; $r++) {
                    $tag = if ($r -eq 0) { 'th' } else { 'td' }
                    $tds = New-Object System.Collections.Generic.List[string]
                    for ($c = 0; $c -lt $maxCols; $c++) {
                        $v = if ($rows[$r].ContainsKey($c)) { [string]$rows[$r][$c] } else { '' }
                        if ($v) { $textParts.Add($v) | Out-Null }
                        $tds.Add("<$tag>" + [System.Net.WebUtility]::HtmlEncode($v) + "</$tag>") | Out-Null
                    }
                    $trs.Add('<tr>' + ($tds -join '') + '</tr>') | Out-Null
                }
                $htmlParts.Add('<div class="table-wrap"><table>' + ($trs -join '') + '</table></div>') | Out-Null
            }
            $result.Html = $htmlParts -join "`n"
            $result.Text = $textParts -join ' '
        } finally {
            $zip.Dispose()
        }
    } catch {}
    return $result
}

function Convert-PptxToHtmlAndText {
    param([string]$FilePath)
    $result = @{ Html = ''; Text = '' }
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
        $zip = [System.IO.Compression.ZipFile]::OpenRead($FilePath)
        try {
            $slideEntries = @($zip.Entries | Where-Object { $_.FullName -match '^ppt/slides/slide(\d+)\.xml$' } |
                Sort-Object { [int]([regex]::Match($_.FullName, 'slide(\d+)').Groups[1].Value) })
            if ($slideEntries.Count -eq 0) { return $result }

            $htmlParts = New-Object System.Collections.Generic.List[string]
            $textParts = New-Object System.Collections.Generic.List[string]
            for ($idx = 0; $idx -lt $slideEntries.Count; $idx++) {
                $sr = New-Object System.IO.StreamReader($slideEntries[$idx].Open(), [System.Text.UTF8Encoding]::new($false))
                try { $sXml = $sr.ReadToEnd() } finally { $sr.Dispose() }
                [xml]$doc = $sXml
                $bodyParts = New-Object System.Collections.Generic.List[string]
                $seenTitle = $false
                foreach ($sp in $doc.SelectNodes('//*[local-name()="sp"]')) {
                    $ph = $sp.SelectSingleNode('.//*[local-name()="ph"]')
                    $phType = if ($ph) { $ph.GetAttribute('type') } else { '' }
                    $isTitle = (-not $seenTitle) -and ($phType -match '^(title|ctrTitle)$')
                    $paras = New-Object System.Collections.Generic.List[string]
                    foreach ($p in $sp.SelectNodes('.//*[local-name()="p"]')) {
                        $line = (($p.SelectNodes('.//*[local-name()="t"]') | ForEach-Object { $_.InnerText }) -join '').Trim()
                        if ($line) {
                            $paras.Add($line) | Out-Null
                            $textParts.Add($line) | Out-Null
                        }
                    }
                    if ($paras.Count -eq 0) { continue }
                    if ($isTitle) {
                        $seenTitle = $true
                        $bodyParts.Add('<h3>' + [System.Net.WebUtility]::HtmlEncode($paras -join ' ') + '</h3>') | Out-Null
                    } elseif ($paras.Count -gt 1) {
                        $lis = ($paras | ForEach-Object { '<li>' + [System.Net.WebUtility]::HtmlEncode($_) + '</li>' }) -join ''
                        $bodyParts.Add("<ul>$lis</ul>") | Out-Null
                    } else {
                        $bodyParts.Add('<p>' + [System.Net.WebUtility]::HtmlEncode($paras[0]) + '</p>') | Out-Null
                    }
                }
                $inner = if ($bodyParts.Count -gt 0) { $bodyParts -join "`n" } else { '<p><em>(Nur Grafik / kein Text)</em></p>' }
                $htmlParts.Add('<section class="pptx-slide"><div class="pptx-slide-num">Folie ' + ($idx + 1) + '</div>' + $inner + '</section>') | Out-Null
            }
            $result.Html = $htmlParts -join "`n"
            $result.Text = $textParts -join ' '
        } finally {
            $zip.Dispose()
        }
    } catch {}
    return $result
}

function Build-StudyHubDocsIndexJs {
    param([string]$HubDir)
    $courseDir = Split-Path -Path $HubDir -Parent
    if (-not $courseDir -or -not (Test-Path -LiteralPath $courseDir -PathType Container)) {
        return "// Automatisch gepflegter Kursdokumente-Index`nwindow.STUDYHUB_DOCS_INDEX = [];`n"
    }
    $hubName = Split-Path -Path $HubDir -Leaf
    $skipDirs = @($hubName, '.git', '.vscode', '.idea', '.agents', '.antigravity', 'node_modules', 'bin', 'obj', 'target', '__pycache__', 'messaging-javadoc', 'bilder', 'Imports')
    $skipFiles = @('AGENTS.md', 'memory.md', 'agent.md', 'README.md', 'README-Vorlage.md', 'CACHEDIR.TAG')
    $allowedExts = @('.pdf', '.docx', '.xlsx', '.pptx', '.md', '.html', '.htm', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.csv', '.txt')

    $allFiles = Get-ChildItem -LiteralPath $courseDir -Recurse -File -ErrorAction SilentlyContinue | Sort-Object FullName
    $entries = New-Object System.Collections.Generic.List[object]

    foreach ($file in $allFiles) {
        $ext = $file.Extension.ToLowerInvariant()
        if ($allowedExts -notcontains $ext) { continue }
        if ($skipFiles -contains $file.Name) { continue }

        $relFromCourse = $file.FullName.Substring($courseDir.Length).TrimStart('\', '/')
        $parts = $relFromCourse -split '[\\/]'
        $skip = $false
        for ($i = 0; $i -lt ($parts.Length - 1); $i++) {
            if ($skipDirs -contains $parts[$i] -or $parts[$i].StartsWith('.')) {
                $skip = $true
                break
            }
        }
        if ($skip) { continue }

        $category = if ($parts.Length -gt 1) { $parts[0] } else { 'Allgemein' }
        $subDesc = if ($parts.Length -gt 2) { ($parts[1..($parts.Length - 2)] -join ' / ') } else { '' }
        $encodedParts = $parts | ForEach-Object { [System.Uri]::EscapeDataString($_) }
        $relUrl = '../../' + ($encodedParts -join '/')

        $docType = 'other'
        $icon = '📄'
        $textContent = ''
        $htmlContent = ''
        if ($ext -eq '.pdf') {
            $docType = 'pdf'; $icon = '📕'
        } elseif ($ext -eq '.docx') {
            $docType = 'docx'; $icon = '📘'
            if ($file.Length -le 15728640) {
                $parsedDocx = Convert-DocxToHtmlAndText -FilePath $file.FullName
                $htmlContent = $parsedDocx.Html
                $textContent = $parsedDocx.Text
            }
        } elseif ($ext -eq '.xlsx') {
            $docType = 'xlsx'; $icon = '📗'
            if ($file.Length -le 15728640) {
                $parsedXlsx = Convert-XlsxToHtmlAndText -FilePath $file.FullName
                $htmlContent = $parsedXlsx.Html
                $textContent = $parsedXlsx.Text
            }
        } elseif ($ext -eq '.pptx') {
            $docType = 'pptx'; $icon = '📙'
            if ($file.Length -le 26214400) {
                $parsedPptx = Convert-PptxToHtmlAndText -FilePath $file.FullName
                $htmlContent = $parsedPptx.Html
                $textContent = $parsedPptx.Text
            }
        } elseif ($ext -eq '.md') {
            $docType = 'markdown'; $icon = '📝'
            if ($file.Length -le 524288) {
                try { $textContent = [System.IO.File]::ReadAllText($file.FullName, [System.Text.UTF8Encoding]::new($false)) } catch {}
            }
        } elseif ($ext -eq '.csv') {
            $docType = 'csv'; $icon = '📊'
            if ($file.Length -le 524288) {
                try { $textContent = [System.IO.File]::ReadAllText($file.FullName, [System.Text.UTF8Encoding]::new($false)) } catch {}
            }
        } elseif ($ext -eq '.txt') {
            $docType = 'text'; $icon = '📃'
            if ($file.Length -le 524288) {
                try { $textContent = [System.IO.File]::ReadAllText($file.FullName, [System.Text.UTF8Encoding]::new($false)) } catch {}
            }
        } elseif ($ext -in @('.png', '.jpg', '.jpeg', '.webp', '.svg')) {
            $docType = 'image'; $icon = '🖼️'
        } elseif ($ext -in @('.html', '.htm')) {
            $docType = 'html'; $icon = '🌐'
        }

        $title = [System.IO.Path]::GetFileNameWithoutExtension($file.Name) -replace '_', ' '
        $idHash = (Get-Utf8Sha256Hex -Text $relFromCourse.ToLowerInvariant()).Substring(0, 12).ToLowerInvariant()

        $entries.Add([PSCustomObject]@{
            id          = 'course-doc-' + $idHash
            title       = $title
            filename    = $file.Name
            category    = $category
            desc        = $subDesc
            type        = $docType
            icon        = $icon
            size        = [int64]$file.Length
            src         = $relUrl
            textContent = $textContent
            htmlContent = $htmlContent
            addedAt     = $file.LastWriteTimeUtc.ToString('o')
        }) | Out-Null
    }

    $json = if ($entries.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject ($entries.ToArray()) -Depth 3 -Compress }
    if ($entries.Count -eq 1 -and -not $json.TrimStart().StartsWith('[')) { $json = "[$json]" }
    return "// Automatisch gepflegter Kursdokumente-Index fuer pages/_dokumente.html`nwindow.STUDYHUB_DOCS_INDEX = $json;`n"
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

function Get-ScrollAddonScript {
    return @'
  <script>
    /* studyhub:scroll – meldet Scrollstand und Seitenlänge an die Fortschrittsleiste im Hub */
    (function (global) {
      "use strict";
      if (!global.parent || global.parent === global) return;
      var queued = false;
      var last = "";
      function report(force) {
        queued = false;
        var root = document.scrollingElement || document.documentElement;
        var vh = root.clientHeight;
        if (!vh) return;
        var y = Math.max(0, Math.round(root.scrollTop));
        var max = Math.max(0, root.scrollHeight - vh);
        var loaded = document.readyState === "complete";
        var key = [y, max, vh, loaded].join("|");
        if (!force && key === last) return;
        last = key;
        try {
          global.parent.postMessage({ channel: "studyhub", type: "scroll:progress", y: y, max: max, vh: vh, loaded: loaded }, "*");
        } catch (_err) {}
      }
      function queue() {
        if (queued) return;
        queued = true;
        global.requestAnimationFrame(function () { report(false); });
      }
      global.addEventListener("scroll", queue, { passive: true });
      global.addEventListener("resize", queue);
      global.addEventListener("load", function () { setTimeout(queue, 0); });
      global.addEventListener("message", function (event) {
        var msg = event && event.data;
        if (event.source === global.parent && msg && msg.type === "scroll:request") report(true);
      });
      if ("ResizeObserver" in global && document.body) new ResizeObserver(queue).observe(document.body);
      queue();
    })(window);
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
        if ($relPath -eq 'pages\_abfrage-trainer.html') {
            $mergedTrainer = Build-CourseTrainerHtml -MasterTrainerPath (Join-Path $MasterRoot $relPath) -HubDir $hubDir -TargetPath $targetPath
            if ($null -ne $mergedTrainer) {
                if (-not (Test-Path -LiteralPath $targetPath -PathType Leaf)) {
                    $changes += [PSCustomObject]@{
                        RelPath       = $relPath
                        Status        = 'NEU'
                        InlineContent = $mergedTrainer
                    }
                } else {
                    $targetHash = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash
                    $mergedHash = Get-Utf8Sha256Hex -Text $mergedTrainer
                    if ($targetHash -ne $mergedHash) {
                        $changes += [PSCustomObject]@{
                            RelPath       = $relPath
                            Status        = 'GEÄNDERT'
                            InlineContent = $mergedTrainer
                        }
                    }
                }
                continue
            }
        }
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

    $generatedDocsJs = Build-StudyHubDocsIndexJs -HubDir $hubDir
    $docsRelPath = 'pages\docs-index.js'
    $docsTargetPath = Join-Path $hubDir $docsRelPath
    if (-not (Test-Path -LiteralPath $docsTargetPath -PathType Leaf)) {
        $changes += [PSCustomObject]@{
            RelPath       = $docsRelPath
            Status        = 'NEU'
            InlineContent = $generatedDocsJs
        }
    } else {
        $existingDocsHash = (Get-FileHash -LiteralPath $docsTargetPath -Algorithm SHA256).Hash
        $newDocsHash = Get-Utf8Sha256Hex -Text $generatedDocsJs
        if ($existingDocsHash -ne $newDocsHash) {
            $changes += [PSCustomObject]@{
                RelPath       = $docsRelPath
                Status        = 'GEÄNDERT'
                InlineContent = $generatedDocsJs
            }
        }
    }

    $pagesSubDir = Join-Path $hubDir 'pages'
    if (Test-Path -LiteralPath $pagesSubDir -PathType Container) {
        $addonBlock = Get-SearchAddonScript
        $scrollAddonBlock = Get-ScrollAddonScript
        $pageFiles = Get-ChildItem -LiteralPath $pagesSubDir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Extension -match '^\.html?$' -and $_.Name -notmatch '^_' }
        foreach ($pf in $pageFiles) {
            $rawPage = [System.IO.File]::ReadAllText($pf.FullName, [System.Text.UTF8Encoding]::new($false))
            $patchedPage = $rawPage
            $pageModified = $false
            if ($patchedPage.IndexOf('search:highlight', [System.StringComparison]::Ordinal) -eq -1) {
                $bodyCloseIdx = $patchedPage.LastIndexOf('</body>', [System.StringComparison]::OrdinalIgnoreCase)
                $patchedPage = if ($bodyCloseIdx -ge 0) {
                    $patchedPage.Insert($bodyCloseIdx, $addonBlock + "`n")
                } else {
                    $patchedPage + "`n" + $addonBlock + "`n"
                }
                $pageModified = $true
            }
            if ($patchedPage.IndexOf('studyhub:scroll', [System.StringComparison]::Ordinal) -eq -1) {
                $bodyCloseIdx = $patchedPage.LastIndexOf('</body>', [System.StringComparison]::OrdinalIgnoreCase)
                $patchedPage = if ($bodyCloseIdx -ge 0) {
                    $patchedPage.Insert($bodyCloseIdx, $scrollAddonBlock + "`n")
                } else {
                    $patchedPage + "`n" + $scrollAddonBlock + "`n"
                }
                $pageModified = $true
            }
            if ($patchedPage -notmatch 'studyhub-editor-agent\.js') {
                $bodyMatch = [regex]::Match($patchedPage, '<body\b[^>]*>', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
                if ($bodyMatch.Success) {
                    $afterBody = $bodyMatch.Index + $bodyMatch.Length
                    $scriptMatch = [regex]::Match($patchedPage.Substring($afterBody), '<script\b', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
                    if ($scriptMatch.Success) {
                        $insertAt = $afterBody + $scriptMatch.Index
                        $patchedPage = $patchedPage.Insert($insertAt, '<script src="../assets/studyhub-editor-agent.js"></script>' + "`n  ")
                        $pageModified = $true
                    }
                }
            }
            $tocPatched = [regex]::Replace(
                $patchedPage,
                '\{\s*rootMargin\s*:\s*(["''])-35% 0px -60% 0px\1\s*\}',
                '{ root: document, rootMargin: ${1}-35% 0px -60% 0px${1} }'
            )
            if ($tocPatched -ne $patchedPage) {
                $patchedPage = $tocPatched
                $pageModified = $true
            }
            if ($pageModified) {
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
