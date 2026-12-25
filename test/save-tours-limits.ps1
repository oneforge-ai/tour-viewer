Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$saveTours = Join-Path $PSScriptRoot '../Save-Tours.ps1'
$root = Join-Path ([System.IO.Path]::GetTempPath()) "save-tours-limits-$PID"
$png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
$scene = "<Scene><Frame><Image>$png</Image></Frame><Duration>80000000</Duration></Scene>"
$place = '<GeoResolution lt="1" ln="2"><FormattedAddress>A</FormattedAddress></GeoResolution>'
$failed = 0

function Test-That($Name, $IsRight, $Shown) {
    if ($IsRight) { Write-Output "ok    $Name" } else { $script:failed++; Write-Output "FAIL  $Name"; Write-Output "      $Shown" }
}

function Get-Tour([string]$Name, [string]$Scenes, [string]$Description = '', [string]$Before = '') {
    $Before + '<Tour Name="' + $Name + '" Description="' + $Description + '" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>' + $Scenes + '</Scenes></Tour>'
}

function Get-PlacePart([string]$Content) {
    $memory = [System.IO.MemoryStream]::new()
    $gzip = [System.IO.Compression.GZipStream]::new($memory, [System.IO.Compression.CompressionLevel]::Optimal)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes("<x>$Content</x>")
    $gzip.Write($bytes, 0, $bytes.Length)
    $gzip.Dispose()
    '<VisualizationLState><cg>' + [Convert]::ToBase64String($memory.ToArray()) + '</cg></VisualizationLState>'
}

function New-Workbook([string]$Path, [string[]]$Items) {
    [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Path))
    $stream = [System.IO.File]::Create($Path)
    $zip = [System.IO.Compression.ZipArchive]::new($stream, 'Create')
    $number = 0
    foreach ($content in @('<workbook/>') + $Items) {
        $writer = [System.IO.StreamWriter]::new($zip.CreateEntry($(if ($number) { "customXml/item$number.xml" } else { 'xl/workbook.xml' }), 'Optimal').Open())
        $writer.Write($content)
        $writer.Dispose()
        $number++
    }
    $zip.Dispose()
    $stream.Dispose()
}

function Save-Folder([string]$Name) {
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    [void](& $saveTours "$root/$Name" "$root/$Name-out")
    $list = @(Import-Csv -LiteralPath "$root/$Name-out/not-saved.csv")
    [pscustomobject]@{
        Seconds = $watch.Elapsed.TotalSeconds
        List = ($list | ForEach-Object { "$($_.File)|$($_.Reason)" }) -join [char]10
        Files = @(Get-ChildItem -LiteralPath "$root/$Name-out" -Recurse -File)
    }
}

function Get-Rows($Result, [string]$Pattern) {
    $file = $Result.Files | Where-Object { $_.FullName -like $Pattern }
    if ($file) { @(Import-Csv -LiteralPath $file.FullName).Count } else { 0 }
}

$description = 'A' * 100000
New-Workbook "$root/letters/long.xlsx" (Get-Tour 'Long' ($scene + '<Scene/>' * 1999) $description)
New-Workbook "$root/letters/other.xlsx" (Get-Tour 'Other' $scene)
$result = Save-Folder 'letters'
$largest = ($result.Files | Measure-Object Length -Maximum).Maximum
Test-That 'a long description in many scenes gives a small file' ($largest -lt 25000000) "$largest bytes"
Test-That 'the list names the rows that scenes.csv does not have' ($result.List -match 'long\.xlsx\|.*scenes\.csv: the rows after row \d+') $result.List.Substring([Math]::Max(0, $result.List.Length - 300))
Test-That 'scenes.csv has the first rows' ((Get-Rows $result '*long-1/scenes.csv') -ge 100) (Get-Rows $result '*long-1/scenes.csv')
Test-That 'the next workbook is complete' ((Get-Rows $result '*other-2/scenes.csv') -eq 1 -and $result.List -notmatch 'other') $result.List

New-Workbook "$root/usual/large.xlsx" (Get-Tour 'Large' ($scene * 2000) ('B' * 5000))
New-Workbook "$root/usual/one scene.xlsx" (Get-Tour 'One' $scene ('C' * 5000000))
New-Workbook "$root/usual/small.xlsx" (Get-Tour 'Small' ($scene * 3) 'D')
$result = Save-Folder 'usual'
Test-That 'large correct tours have each row, and the list is empty' ($result.List -eq '' -and (Get-Rows $result '*large-1/scenes.csv') -eq 2000 -and (Get-Rows $result '*one scene-2/scenes.csv') -eq 1 -and (Get-Rows $result '*small-3/scenes.csv') -eq 3) $result.List

$spaces = Get-PlacePart (' ' * 19000000)
New-Workbook "$root/spaces/a.xlsx" (@(Get-Tour 'T' $scene) + @($spaces) * 8)
New-Workbook "$root/spaces/b.xlsx" @((Get-Tour 'T' $scene), $spaces, (Get-PlacePart $place))
$result = Save-Folder 'spaces'
Test-That 'the list names a workbook with too much unpacked data' ($result.List -match '^a\.xlsx\|.*the saved places: customXml/item7\.xml is not saved, because the file holds too much data') $result.List
Test-That 'one large part is not too much data' ($result.List -notmatch 'b\.xlsx' -and (Get-Rows $result '*b-2/places.csv') -eq 1) $result.List

$manyPlaces = Get-PlacePart ('<GeoResolution lt="1" ln="1"/>' * 600000)
New-Workbook "$root/places/a.xlsx" (@(Get-Tour 'T' $scene) + @($manyPlaces) * 3)
New-Workbook "$root/places/b.xlsx" @((Get-Tour 'T' $scene), (Get-PlacePart ('<GeoResolution lt="95" ln="1"/>' * 600000)))
New-Workbook "$root/places/c.xlsx" @((Get-Tour 'T' $scene), (Get-PlacePart ('<GeoResolution lt="1" ln="1"><AddressFields>' + '<a/>' * 3000000 + '</AddressFields></GeoResolution>')))
New-Workbook "$root/places/d.xlsx" (Get-Tour 'Last' $scene)
$result = Save-Folder 'places'
Test-That 'workbooks with very many places do not hold the run' ($result.Seconds -lt 180) "$($result.Seconds) seconds"
Write-Output "      $([Math]::Round($result.Seconds)) seconds"
Test-That 'the list names the places that are above the limit' ($result.List -ceq "a.xlsx|the saved places after place 100000`nb.xlsx|the saved places after place 100000") $result.List
Test-That 'the last workbook has its page' (@($result.Files | Where-Object { $_.Name -eq 'index.html' }).Count -eq 1 -and (Get-Rows $result '*d-4/scenes.csv') -eq 1) ''

$usualPlaces = (0..39999 | ForEach-Object { '<GeoResolution lt="1" ln="' + ($_ / 1000).ToString([cultureinfo]::InvariantCulture) + '"><AddressFields><a>0</a><a>1</a><a>2</a><a>3</a><a>4</a><a>5</a><a>6</a></AddressFields></GeoResolution>' }) -join ''
New-Workbook "$root/correct/a.xlsx" @((Get-Tour 'T' $scene), (Get-PlacePart $usualPlaces))
$result = Save-Folder 'correct'
$first = @(Import-Csv -LiteralPath ($result.Files | Where-Object { $_.Name -eq 'places.csv' }).FullName)
Test-That '40,000 places are complete' ($first.Count -eq 40000 -and $result.List -eq '') "$($first.Count) $($result.List)"
Test-That 'a place has its address' (($first[0].City, $first[0].County, $first[0].State, $first[0].'Postal code', $first[0].Country -join ' ') -eq '1 2 3 4 5') "$($first[0])"

$comment = '<!--' + 'c' * 5000 + '-->'
New-Workbook "$root/lost/a picture too.xlsx" @((Get-Tour 'A' '<Scene/>'), (Get-Tour 'B' $scene '' $comment))
New-Workbook "$root/lost/alone.xlsx" @((Get-Tour 'A' $scene), (Get-Tour 'B' $scene '' $comment))
New-Workbook "$root/lost/both here.xlsx" @((Get-Tour 'A' '<Scene/>'), (Get-Tour 'B' $scene))
New-Workbook "$root/lost/large.xlsx" @((Get-Tour 'A' $scene), ((Get-Tour 'B' $scene) + ' ' * 20000000))
New-Workbook "$root/lost/large and lost.xlsx" @((Get-Tour 'A' $scene), ((Get-Tour 'B' $scene) + ' ' * 20000000), (Get-Tour 'C' $scene '' $comment))
$result = Save-Folder 'lost'
$counted = 'Find-Tours.ps1 counted {0} tours, and this script found 1'
$expected = @(
    "a picture too.xlsx|tour 1, scene 1: the workbook holds no picture; $($counted -f 2)"
    "alone.xlsx|$($counted -f 2)"
    'both here.xlsx|tour 1, scene 1: the workbook holds no picture'
    "large and lost.xlsx|customXml/item2.xml is larger than 20 MB; $($counted -f 3)"
    'large.xlsx|customXml/item2.xml is larger than 20 MB'
)
Test-That 'the list names each lost tour one time' (($result.List -split [char]10 | Sort-Object) -join [char]10 -ceq (($expected | Sort-Object) -join [char]10)) $result.List

[void](New-Item -ItemType Directory "$root/closed")
chmod 000 "$root/closed"
$result = Save-Folder 'closed'
Test-That 'the list names a folder that refuses the read' ($result.List -match '^\.\|.') $result.List
chmod 700 "$root/closed"
New-Workbook "$root/partly/open.xlsx" (Get-Tour 'A' $scene)
[void](New-Item -ItemType Directory "$root/partly/closed", "$root/partly/partly")
chmod 000 "$root/partly/closed" "$root/partly/partly"
$result = Save-Folder 'partly'
Test-That 'the list names a closed subfolder' (($result.List -split [char]10 | ForEach-Object { $_.Split('|')[0] }) -join ' ' -ceq 'closed partly') $result.List
chmod 700 "$root/partly/closed" "$root/partly/partly"

Remove-Item -LiteralPath $root -Recurse
if ($failed) { Write-Output "$failed cases failed"; exit 1 }
Write-Output 'All cases passed'
