Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$root = Join-Path ([System.IO.Path]::GetTempPath()) "way-2-again-$PID"
$png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
$failed = 0

function Test-That($Name, $IsRight, $Shown) {
    if ($IsRight) { Write-Output "ok    $Name" } else { $script:failed++; Write-Output "FAIL  $Name"; Write-Output "      $Shown" }
}

function Get-Workbook([string]$TourName) {
    $tour = '<Tour Name="' + $TourName + '" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes><Scene><Frame><Image>' + $png + '</Image></Frame><Duration>80000000</Duration></Scene></Scenes></Tour>'
    $memory = [System.IO.MemoryStream]::new()
    $zip = [System.IO.Compression.ZipArchive]::new($memory, 'Create', $true)
    $writer = [System.IO.StreamWriter]::new($zip.CreateEntry('customXml/item1.xml', 'Optimal').Open())
    $writer.Write($tour)
    $writer.Dispose()
    $zip.Dispose()
    , $memory.ToArray()
}

function Get-TwoOutputs([string]$Script, $First, $Second, [string]$SecondName = 'my-workbook.xlsx') {
    $folder = Join-Path $root ([guid]::NewGuid())
    foreach ($part in 'one', 'two') { [void](New-Item -ItemType Directory "$folder/$part") }
    [System.IO.File]::WriteAllText("$folder/way-2.ps1", $Script)
    [System.IO.File]::WriteAllBytes("$folder/one/my-workbook.xlsx", $First)
    [System.IO.File]::WriteAllBytes("$folder/two/$SecondName", $Second)
    $commands = "Set-Location '$folder/one'; . ../way-2.ps1; 'SECOND RUN'; Set-Location ../two; . ../way-2.ps1"
    $printed = (pwsh -NoProfile -Command $commands 2>&1 | Out-String) -split 'SECOND RUN'
    [pscustomobject]@{ First = $printed[0]; Second = $printed[1]; PicturesOfSecond = @(Get-ChildItem "$folder/two" -Filter *.png).Count }
}

$first = Get-Workbook 'First workbook'
$second = Get-Workbook 'Second workbook'
$changedList = [byte[]]$second.Clone()
$changedList[[System.BitConverter]::ToInt32($second, $second.Length - 6)] = 0
$passwordFile = [byte[]](0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1) + (New-Object byte[] 600)
$badFiles = [ordered]@{
    'a file with a password' = $passwordFile
    'a damaged list of the parts' = $changedList
    'a lost end' = [byte[]]$second[0..($second.Length - 40)]
    'an empty file' = [byte[]]@()
}

foreach ($language in '', '.de', '.fr', '.ja') {
    $page = "open-a-3d-maps-tour-without-excel$language.md"
    $script = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot "../docs/$page")) -split '`{3}powershell\r?\n')[1].Split('```')[0]
    foreach ($name in $badFiles.Keys) {
        $result = Get-TwoOutputs $script $first $badFiles[$name]
        Test-That "${page}: a good workbook and then $name give an error, and no old table" ($result.First -match 'First workbook' -and $result.Second -match 'Exception|Error' -and $result.Second -notmatch 'First workbook|tour1-scene') $result.Second
    }
    $result = Get-TwoOutputs $script $first $second 'my-workbook.xlsx.xlsm'
    Test-That "${page}: a good workbook and then a wrong name give an error, and no old table" ($result.Second -match 'Cannot find path' -and $result.Second -notmatch 'First workbook|tour1-scene' -and $result.PicturesOfSecond -eq 0) $result.Second
    $result = Get-TwoOutputs $script $first $second
    Test-That "${page}: two good workbooks give two tables" ($result.First -match 'First workbook' -and $result.Second -match 'Second workbook' -and $result.Second -notmatch 'First workbook|Exception|Error' -and $result.PicturesOfSecond -eq 1) $result.Second
    $result = Get-TwoOutputs $script $passwordFile $second
    Test-That "${page}: a bad file and then a good workbook give the table of the good one" ($result.First -match 'Exception|Error' -and $result.Second -match 'Second workbook' -and $result.Second -notmatch 'Exception|Error' -and $result.PicturesOfSecond -eq 1) $result.Second
}
Remove-Item -LiteralPath $root -Recurse
if ($failed) { Write-Output "$failed cases failed"; exit 1 }
Write-Output 'All cases passed'
