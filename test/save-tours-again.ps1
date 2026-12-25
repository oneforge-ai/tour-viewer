Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$saveTours = Join-Path $PSScriptRoot '../Save-Tours.ps1'
$root = Join-Path ([System.IO.Path]::GetTempPath()) "save-tours-again-$PID"
$png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
$scene = "<Scene><Frame><Image>$png</Image></Frame><Duration>80000000</Duration></Scene>"
$place = '<GeoResolution lt="1" ln="2"><FormattedAddress>A</FormattedAddress></GeoResolution>'
$failed = 0

function Test-That($Name, $IsRight, $Shown) {
    if ($IsRight) { Write-Output "ok    $Name" } else { $script:failed++; Write-Output "FAIL  $Name"; Write-Output "      $Shown" }
}

function Get-Tour([string]$Name, [string]$Description = '', [string]$Before = '', [string]$Scenes = $scene) {
    $Before + '<Tour Name="' + $Name + '" Description="' + $Description + '" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>' + $Scenes + '</Scenes></Tour>'
}

function Get-PlacePart([string]$Content, [switch]$Damaged) {
    $memory = [System.IO.MemoryStream]::new()
    $gzip = [System.IO.Compression.GZipStream]::new($memory, [System.IO.Compression.CompressionLevel]::Optimal)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes("<x>$Content</x>")
    $gzip.Write($bytes, 0, $bytes.Length)
    $gzip.Dispose()
    $packed = $memory.ToArray()
    if ($Damaged) { foreach ($at in 10..($packed.Length - 1)) { $packed[$at] = 0xFF } }
    '<VisualizationLState><cg>' + [Convert]::ToBase64String($packed) + '</cg></VisualizationLState>'
}

function Save-Workbooks([string]$Name, $Workbooks) {
    [void][System.IO.Directory]::CreateDirectory("$root/$Name")
    foreach ($file in $Workbooks.Keys) {
        $stream = [System.IO.File]::Create("$root/$Name/$file")
        $zip = [System.IO.Compression.ZipArchive]::new($stream, 'Create')
        $number = 0
        foreach ($content in $Workbooks[$file]) {
            $number++
            $writer = [System.IO.StreamWriter]::new($zip.CreateEntry("customXml/item$number.xml", 'Optimal').Open())
            $writer.Write($content)
            $writer.Dispose()
        }
        $zip.Dispose()
        $stream.Dispose()
    }
    [void](& $saveTours "$root/$Name" "$root/$Name-out")
    $reasons = @{}
    foreach ($row in Import-Csv -LiteralPath "$root/$Name-out/not-saved.csv") { $reasons[$row.File] = $row.Reason }
    [pscustomobject]@{ Reasons = $reasons; Folder = "$root/$Name-out"; Page = [System.IO.File]::ReadAllText("$root/$Name-out/index.html") }
}

function Get-RowCount($Result, [string]$Workbook, [string]$File) {
    $path = Get-ChildItem -LiteralPath $Result.Folder -Recurse -Filter $File | Where-Object { $_.Directory.Name -like "$Workbook-*" }
    if ($path) { @(Import-Csv -LiteralPath $path.FullName).Count } else { 0 }
}

$comment = '<!--' + 'c' * 5000 + '-->'
$lost = Get-Tour 'Lost' '' $comment
$result = Save-Workbooks 'lost' ([ordered]@{
    'damaged and lost.xlsx' = (Get-Tour 'A'), '<Tour', $lost
    'two damaged and lost.xlsx' = (Get-Tour 'A'), '<Tour', '<Tour', $lost
    'damaged and two lost.xlsx' = (Get-Tour 'A'), '<Tour', $lost, $lost
    'damaged, large, and lost.xlsx' = (Get-Tour 'A'), '<Tour', ((Get-Tour 'B') + ' ' * 20000000), $lost
    'only damaged.xlsx' = (Get-Tour 'A'), '<Tour'
    'damaged and large.xlsx' = (Get-Tour 'A'), '<Tour', ((Get-Tour 'B') + ' ' * 20000000)
    'correct.xlsx' = (Get-Tour 'A'), (Get-Tour 'B')
})
$counted = 'Find-Tours\.ps1 counted {0} tours, and this script found 1$'
foreach ($case in @('damaged and lost', 2), @('two damaged and lost', 2), @('damaged and two lost', 3), @('damaged, large, and lost', 3)) {
    $reason = $result.Reasons["$($case[0]).xlsx"]
    Test-That "$($case[0]): the list names the damaged part and the lost tour" ($reason -match 'customXml/item2\.xml is damaged' -and $reason -match ($counted -f $case[1])) $reason
}
foreach ($name in 'only damaged', 'damaged and large') {
    $reason = $result.Reasons["$name.xlsx"]
    Test-That "${name}: the list names the parts, and no lost tour" ($reason -match 'customXml/item2\.xml is damaged' -and $reason -notmatch 'counted') $reason
}
Test-That 'the list does not name a correct workbook' (-not $result.Reasons.ContainsKey('correct.xlsx')) $result.Reasons['correct.xlsx']

$result = Save-Workbooks 'texts' ([ordered]@{
    'long.xlsx' = (Get-Tour 'Long' ('D' * 100000) '' ($scene + '<Scene/>' * 1999)), (Get-Tour 'Second' ('E' * 6000))
    'short.xlsx' = , (Get-Tour 'Short' ('F' * 5000))
})
$secondTour = $result.Page.Substring($result.Page.IndexOf('Tour 2'))
Test-That 'the page does not promise a text that scenes.csv does not have' ((Get-RowCount $result 'long' 'scenes.csv') -lt 2000 -and $result.Page -notmatch 'the full text is in') $secondTour.Substring(0, 80)
Test-That 'the page says where a cut text can be' ($secondTour -match 'E{5000}</bdi> \(scenes\.csv can have the full text\)') $secondTour.Substring(0, 80)
Test-That 'the page shows a short text with no such sentence' ($result.Page -match 'F{5000}</bdi></p>') ''

$tooMuch = 'customXml/item7\.xml is not saved, because the file holds too much data'
$largePlaces = Get-PlacePart (' ' * 20000001)
$largeTour = (Get-Tour 'B') + ' ' * 20000000
$goodPlaces = Get-PlacePart $place
$result = Save-Workbooks 'limits' ([ordered]@{
    'large places.xlsx' = @(Get-Tour 'A') + @($largePlaces) * 8
    'large tours.xlsx' = @(Get-Tour 'A') + @($largeTour) * 8
    'places and tours.xlsx' = @(Get-Tour 'A') + @($largePlaces, $largeTour) * 4
    'below the limit.xlsx' = @(Get-Tour 'A') + @($largePlaces) * 4 + @($goodPlaces)
    'small damaged places.xlsx' = @(Get-Tour 'A') + @(Get-PlacePart $place -Damaged) * 8 + @($goodPlaces)
    'after.xlsx' = (Get-Tour 'A'), $goodPlaces
})
foreach ($name in 'large places', 'large tours', 'places and tours') {
    $reason = $result.Reasons["$name.xlsx"]
    Test-That "${name}: the limit of the workbook ends the read" ($reason -match 'customXml/item6\.xml is larger than 20 MB' -and $reason -match $tooMuch) $reason
    Test-That "${name}: the first tour is complete" ((Get-RowCount $result $name 'scenes.csv') -eq 1) ''
}
$reason = $result.Reasons['below the limit.xlsx']
Test-That 'four large parts are below the limit' ($reason -notmatch 'too much data' -and (Get-RowCount $result 'below the limit' 'places.csv') -eq 1) $reason
$reason = $result.Reasons['small damaged places.xlsx']
Test-That 'small damaged parts do not use the limit' ($reason -match 'customXml/item9\.xml is damaged' -and $reason -notmatch 'too much data' -and (Get-RowCount $result 'small damaged places' 'places.csv') -eq 1) $reason
Test-That 'the next workbook is complete' (-not $result.Reasons.ContainsKey('after.xlsx') -and (Get-RowCount $result 'after' 'places.csv') -eq 1) $result.Reasons['after.xlsx']

Remove-Item -LiteralPath $root -Recurse
if ($failed) { Write-Output "$failed cases failed"; exit 1 }
Write-Output 'All cases passed'
