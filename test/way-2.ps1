Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$root = Join-Path ([System.IO.Path]::GetTempPath()) "way-2-$PID"
$png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
$tour = '<Tour Name="Cities" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes><Scene><Frame><Image>' + $png + '</Image></Frame><Duration>80000000</Duration></Scene></Scenes></Tour>'
$failed = 0

function Test-That($Name, $IsRight, $Shown) {
    if ($IsRight) { Write-Output "ok    $Name" } else { $script:failed++; Write-Output "FAIL  $Name"; Write-Output "      $Shown" }
}

function Get-Workbook($Parts) {
    $memory = [System.IO.MemoryStream]::new()
    $zip = [System.IO.Compression.ZipArchive]::new($memory, 'Create', $true)
    foreach ($name in $Parts.Keys) {
        $writer = [System.IO.StreamWriter]::new($zip.CreateEntry($name, 'Optimal').Open())
        $writer.Write($Parts[$name])
        $writer.Dispose()
    }
    $zip.Dispose()
    , $memory.ToArray()
}

function Get-Result($Script, $Bytes) {
    $folder = Join-Path $root ([guid]::NewGuid())
    [void](New-Item -ItemType Directory $folder)
    [System.IO.File]::WriteAllBytes("$folder/my-workbook.xlsx", $Bytes)
    [System.IO.File]::WriteAllText("$folder/way-2.ps1", $Script)
    Push-Location $folder
    $printed = (pwsh -NoProfile -File ./way-2.ps1 2>&1 | Out-String).Trim()
    Pop-Location
    [pscustomobject]@{ Printed = $printed; Pictures = @(Get-ChildItem $folder -Filter *.png).Count }
}

$good = Get-Workbook ([ordered]@{ 'xl/workbook.xml' = '<workbook/>'; 'customXml/item1.xml' = $tour })
$noTour = Get-Workbook ([ordered]@{ 'xl/workbook.xml' = '<workbook/>'; 'customXml/item1.xml' = '<other/>' })
$damagedPart = Get-Workbook ([ordered]@{ 'xl/workbook.xml' = '<workbook/>'; 'customXml/item1.xml' = $tour.Substring(0, 200) })
$changedList = [byte[]]$good.Clone()
$changedList[[System.BitConverter]::ToInt32($good, $good.Length - 6)] = 0
$damaged = [ordered]@{
    'one changed byte in the list of the parts' = $changedList
    '10 lost bytes in the middle' = [byte[]]($good[0..99] + $good[110..($good.Length - 1)])
    'a lost end' = [byte[]]$good[0..($good.Length - 40)]
    'a tour that is not complete' = $damagedPart
}

foreach ($language in '', '.de', '.fr', '.ja') {
    $page = "open-a-3d-maps-tour-without-excel$language.md"
    $script = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot "../docs/$page")) -split '```powershell\r?\n')[1].Split('```')[0]
    $result = Get-Result $script $good
    Test-That "${page}: a good workbook gives its table and its picture, and no error" ($result.Printed -match 'tour1-scene1\.png +1 +8' -and $result.Printed -notmatch 'Exception|Error' -and $result.Pictures -eq 1) $result.Printed
    $result = Get-Result $script $noTour
    Test-That "${page}: a workbook with no tour prints nothing" ($result.Printed -eq '') $result.Printed
    foreach ($name in $damaged.Keys) {
        $result = Get-Result $script $damaged[$name]
        Test-That "${page}: $name gives an error" ($result.Printed -match 'Exception|Error') "printed: $($result.Printed)"
    }
}
Remove-Item -LiteralPath $root -Recurse
if ($failed) { Write-Output "$failed cases failed"; exit 1 }
Write-Output 'All cases passed'
