param([string]$Samples)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$findTours = Join-Path $PSScriptRoot '../Find-Tours.ps1'
$document = Join-Path $PSScriptRoot '../docs/find-tours.md'
$root = '/tmp/workbooks'
$locked = '/tmp/locked'
$failedCases = 0

function Assert-Equal($Name, $Actual, $Expected) {
    if ("$Actual" -ceq "$Expected") {
        Write-Output "ok    $Name"
        return
    }
    $script:failedCases++
    Write-Output "FAIL  $Name"
    Write-Output "      expected: $Expected"
    Write-Output "      actual:   $Actual"
}

function Get-TourXml([int]$Scenes, [string]$Namespace = 'http://microsoft.data.visualization.engine.tours/1.0') {
    $scene = '<Scene><Duration>60000000</Duration><LayersContent>&lt;Scene&gt;&lt;/Scene&gt;</LayersContent></Scene>'
    '<?xml version="1.0" encoding="utf-16"?><Tour Name="T" xmlns="' + $Namespace + '"><!-- <Scene/> --><Scenes>' + ($scene * $Scenes) + '</Scenes></Tour>'
}

function Get-Utf8([string]$Text) { , [System.Text.Encoding]::UTF8.GetBytes($Text) }
function Get-Utf16([string]$Text) { , [System.Text.Encoding]::Unicode.GetBytes([string][char]0xFEFF + $Text) }
function Get-Utf16WithNoMark([string]$Text) { , [System.Text.Encoding]::Unicode.GetBytes($Text) }
function Get-Utf16BigEndianWithNoMark([string]$Text) { , [System.Text.Encoding]::BigEndianUnicode.GetBytes($Text) }

function New-Workbook([string]$Path, $Parts) {
    [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Path))
    $file = [System.IO.File]::Create($Path)
    $zip = [System.IO.Compression.ZipArchive]::new($file, 'Create')
    foreach ($name in @('xl/workbook.xml') + @($Parts.Keys)) {
        $stream = $zip.CreateEntry($name, 'Fastest').Open()
        $content = if ($name -eq 'xl/workbook.xml') { Get-Utf8 '<workbook/>' } else { $Parts[$name] }
        if ($content -is [long]) {
            $block = [byte[]]::new(1000000)
            [Array]::Fill($block, [byte]32)
            for ($left = $content; $left -gt 0; $left -= $block.Length) {
                $stream.Write($block, 0, [Math]::Min($left, $block.Length))
            }
        } else {
            $stream.Write($content, 0, $content.Length)
        }
        $stream.Dispose()
    }
    $zip.Dispose()
    $file.Dispose()
}

function Get-Snapshot([string]$Folder) {
    Get-ChildItem -LiteralPath $Folder -Recurse -Force -File | Sort-Object FullName | ForEach-Object {
        $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
        "$($_.FullName) $($_.LastWriteTimeUtc.Ticks) $hash"
    }
}

function Set-DeclaredSize([string]$Path, [int]$From, [int]$To) {
    $bytes = [System.IO.File]::ReadAllBytes($Path)
    $old = [System.BitConverter]::GetBytes($From)
    $new = [System.BitConverter]::GetBytes($To)
    $changes = 0
    for ($at = 0; $at -le $bytes.Length - 4; $at++) {
        if ($bytes[$at] -eq $old[0] -and $bytes[$at + 1] -eq $old[1] -and $bytes[$at + 2] -eq $old[2] -and $bytes[$at + 3] -eq $old[3]) {
            $new.CopyTo($bytes, $at)
            $changes++
        }
    }
    if ($changes -eq 0) { throw 'The declared size was not found.' }
    [System.IO.File]::WriteAllBytes($Path, $bytes)
}

New-Workbook "$root/example/Sales 2024.xlsx" ([ordered]@{ 'customXml/item1.xml' = Get-Utf16 (Get-TourXml 4); 'customXml/item2.xml' = Get-Utf16 (Get-TourXml 3) })
New-Workbook "$root/example/old/Stores [1].xlsm" ([ordered]@{ 'customXml/item3.xml' = Get-Utf8 (Get-TourXml 2) })
New-Workbook "$root/example/Budget.xlsx" @{}
[System.IO.File]::WriteAllBytes("$root/example/Copy of Sales.xlsx", [System.IO.File]::ReadAllBytes("$root/example/Sales 2024.xlsx")[0..299])
foreach ($file in Get-ChildItem -LiteralPath "$root/example" -Recurse -File) { $file.LastWriteTimeUtc = [datetime]::new(2024, 5, 17, 9, 30, 0, [System.DateTimeKind]::Utc) }

New-Workbook "$root/utf-16 big-endian.xlsx" @{ 'customXml/item1.xml' = Get-Utf16BigEndianWithNoMark (Get-TourXml 1) }
New-Workbook "$root/utf-16.xlsx" @{ 'customXml/item1.xml' = Get-Utf16WithNoMark (Get-TourXml 1) }
New-Workbook "$root/no scene.xlsx" @{ 'customXml/item1.xml' = Get-Utf16 (Get-TourXml 0) }
New-Workbook "$root/a/b/binary.XLSB" @{ 'CustomXml/Item12.xml' = Get-Utf16 (Get-TourXml 5) }
New-Workbook "$root/other tour.xlsx" @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1 'http://example.com/tours') }
New-Workbook "$root/other place.xlsx" @{ 'xl/item1.xml' = Get-Utf8 (Get-TourXml 1) }
New-Workbook "$root/notes.zip" @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1) }
New-Workbook ($root + '/~$Sales 2024.xlsx') @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1) }
New-Workbook "$root/damaged part.xlsx" ([ordered]@{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1).Replace('</Scenes></Tour>', ''); 'customXml/item2.xml' = Get-Utf8 (Get-TourXml 1) })
New-Workbook "$root/large part.xlsx" ([ordered]@{ 'customXml/item1.xml' = [long]300000001; 'customXml/item2.xml' = Get-Utf8 (Get-TourXml 1) })
New-Workbook "$root/large part with a false size.xlsx" @{ 'customXml/item1.xml' = [long]300000001 }
Set-DeclaredSize "$root/large part with a false size.xlsx" 300000001 1000
New-Workbook "$root/part at the limit.xlsx" @{ 'customXml/item1.xml' = [long]300000000 }
[System.IO.File]::WriteAllText("$root/not a zip.xlsx", 'State,County')
[System.IO.File]::WriteAllText("$root/empty.xlsx", '')
[System.IO.File]::WriteAllBytes("$root/password.xlsx", [byte[]](0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0))

$expected = [ordered]@{
    'a tour in UTF-16, and two tours|example/Sales 2024.xlsx' = '2|7|'
    'a tour in UTF-8, a subfolder, a space, and [1]|example/old/Stores [1].xlsm' = '1|2|'
    'a workbook with no tour|example/Budget.xlsx' = 'no object'
    'a damaged ZIP file|example/Copy of Sales.xlsx' = '||not read: the ZIP file is damaged'
    'UTF-16 big-endian with no byte order mark|utf-16 big-endian.xlsx' = '1|1|'
    'UTF-16 with no byte order mark|utf-16.xlsx' = '1|1|'
    'a tour with no scene|no scene.xlsx' = '1|0|'
    'an .xlsb file two folders down|a/b/binary.XLSB' = '1|5|'
    'a part Tour of a different program|other tour.xlsx' = 'no object'
    'a tour in a different place|other place.xlsx' = 'no object'
    'a file with a different extension|notes.zip' = 'no object'
    'a lock file of Excel|~$Sales 2024.xlsx' = 'no object'
    'a damaged part and a good part|damaged part.xlsx' = '1|1|not read: customXml/item1.xml is damaged'
    'a part above the limit and a good part|large part.xlsx' = '1|1|not read: customXml/item1.xml is larger than 300 MB'
    'a part above the limit with a false size|large part with a false size.xlsx' = '0|0|not read: customXml/item1.xml is damaged'
    'a part of white space at the limit|part at the limit.xlsx' = '0|0|not read: customXml/item1.xml is damaged'
    'a file that is not a ZIP file|not a zip.xlsx' = '||not read: the file is not a ZIP file, so it is not a workbook'
    'an empty file|empty.xlsx' = '||not read: the file is not a ZIP file, so it is not a workbook'
    'a file with a password|password.xlsx' = '||not read: the file has a password, or it is an old .xls file'
}

$before = Get-Snapshot $root
$results = @(& $findTours $root)
$after = Get-Snapshot $root

foreach ($case in $expected.Keys) {
    $name, $path = $case -split '\|', 2
    $found = @($results | Where-Object { $_.Path -ceq "$root/$path" })
    $actual = if ($found.Count -eq 0) { 'no object' } else { ($found | ForEach-Object { "$($_.Tours)|$($_.Scenes)|$($_.Problem)" }) -join ' + ' }
    Assert-Equal $name $actual $expected[$case]
}
Assert-Equal 'no object for a different path' $results.Count @($expected.Values | Where-Object { $_ -ne 'no object' }).Count
Assert-Equal 'the script changes no file and makes no file' ($after -join "`n") ($before -join "`n")

$sales = $results | Where-Object { $_.Path -like '*/Sales 2024.xlsx' }
Assert-Equal 'the date of the last change' $sales.LastWriteTime.ToUniversalTime().ToString('s') '2024-05-17T09:30:00'
Assert-Equal 'the names of the columns' ($sales.PSObject.Properties.Name -join ',') 'Path,Tours,Scenes,LastWriteTime,Problem'

New-Workbook "$locked/folder [1]/closed.xlsx" @{}
New-Workbook "$locked/folder [1]/hidden/unseen.xlsx" @{}
New-Workbook "$locked/folder [1]/open.xlsx" @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1) }
chmod 000 "$locked/folder [1]/closed.xlsx" "$locked/folder [1]/hidden"
$lockedResults = @(& $findTours "$locked/folder [1]")
$summary = ($lockedResults | Sort-Object Path | ForEach-Object { "$([System.IO.Path]::GetFileName($_.Path)):$($_.Tours):$($_.Problem -like 'not read: *denied*')" }) -join ' '
Assert-Equal 'a file and a folder with no permission, in a folder with [1]' $summary 'closed.xlsx::True hidden::True open.xlsx:1:False'
chmod 700 "$locked/folder [1]/hidden"

$tree = [System.Management.Automation.Language.Parser]::ParseFile($findTours, [ref]$null, [ref]$null)
$cloudTest = $tree.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-CloudOnly' }, $true)
. ([scriptblock]::Create($cloudTest.Extent.Text))
$attributes = [ordered]@{ 'OneDrive, only in the cloud' = 5248544; 'recall on read' = 0x400020; 'recall on open' = 0x40020; 'offline' = 0x1020; 'OneDrive, on the disk' = 525344; 'archive' = 0x20 }
Assert-Equal 'a file that is only in the cloud' (($attributes.Values | ForEach-Object { Test-CloudOnly $_ }) -join ' ') 'True True True True False False'

$message = try { & $findTours "$root/absent"; 'no error' } catch { $_.Exception.Message }
Assert-Equal 'a folder that does not exist' $message "This is not a folder: $root/absent"

$csv = & $findTours "$root/example" | ConvertTo-Csv -NoTypeInformation
Assert-Equal 'the result as CSV' $csv.Count 4

$example = (& $findTours "$root/example" | Sort-Object Path | Out-String).Trim() -replace [char]0x202F, ' ' -replace ' +(?=\n|$)', ''
$documented = [regex]::Match([System.IO.File]::ReadAllText($document), '(?s)```text\n(.*?)\n```').Groups[1].Value
Assert-Equal 'the example of the document is the output' $documented $example

$part = [long]290000000
New-Workbook '/tmp/many/large.xlsx' ([ordered]@{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1); 'customXml/item2.xml' = $part; 'customXml/item3.xml' = $part; 'customXml/item4.xml' = $part; 'customXml/item5.xml' = $part; 'customXml/item6.xml' = $part })
$many = & $findTours '/tmp/many'
Assert-Equal 'a workbook with more than 1 GB of tour parts' "$($many.Tours)|$($many.Scenes)|$($many.Problem)" '1|1|not read: customXml/item2.xml is damaged; customXml/item3.xml is damaged; customXml/item4.xml is damaged; customXml/item5.xml and the parts after it, because the file holds too much data'

New-Workbook '/tmp/outside/target.xlsx' @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1) }
New-Workbook '/tmp/links/plain.xlsx' @{ 'customXml/item1.xml' = Get-Utf8 (Get-TourXml 1) }
[void](New-Item -ItemType SymbolicLink -Path '/tmp/links/link.xlsx' -Target '/tmp/outside/target.xlsx')
$links = (& $findTours '/tmp/links' | Sort-Object Path | ForEach-Object { "$([System.IO.Path]::GetFileName($_.Path)):$($_.Tours):$($_.Problem)" }) -join ' '
Assert-Equal 'a file that is a symbolic link' $links 'link.xlsx::not read: the file is a symbolic link plain.xlsx:1:'

if ($Samples) {
    $before = Get-Snapshot $Samples
    $results = @(& $findTours $Samples | Sort-Object Path)
    $after = Get-Snapshot $Samples
    $results | Format-Table @{ Name = 'File'; Expression = { [System.IO.Path]::GetFileName($_.Path) } }, Tours, Scenes, LastWriteTime, Problem | Out-String
    Assert-Equal 'the samples' (($results | ForEach-Object { "$([System.IO.Path]::GetFileName($_.Path)) $($_.Tours) $($_.Scenes)$($_.Problem)" }) -join ', ') 'a.xlsx 3 17, b.xlsx 1 4, c.xlsx 1 4'
    Assert-Equal 'the samples have the same hash and time' ($after -join "`n") ($before -join "`n")
}

Write-Output "PowerShell $($PSVersionTable.PSVersion), $script:failedCases failed cases"
exit [Math]::Min($script:failedCases, 1)
