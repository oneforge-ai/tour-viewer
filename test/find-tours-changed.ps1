param([int]$Seed = 1086, [int]$First = 1, [int]$Count = 2400, [string]$Only = '*')

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$findTours = Join-Path $PSScriptRoot '../Find-Tours.ps1'
$root = '/tmp/changed'
$commandFolder = '/tmp/started-here'
$tourName = 'customXml/item1.xml'
$secondsForSmallFile = 10
$secondsForLargeFile = 120
$megabytesOfMemory = 1000
$failedCases = 0
$longestSeconds = 0
$largestMegabytes = 0

function Write-Failure([string]$Name, $Reasons) {
    $script:failedCases++
    Write-Output "FAIL  $Name"
    foreach ($reason in $Reasons) { Write-Output "      $reason" }
}

function Get-Utf8([string]$Text) { , [System.Text.Encoding]::UTF8.GetBytes($Text) }

function Get-TourXml([int]$Scenes) {
    $scene = '<Scene><Duration>60000000</Duration><LayersContent>&lt;Scene&gt;&lt;/Scene&gt;</LayersContent></Scene>'
    '<?xml version="1.0"?><Tour Name="T" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><!-- <Scene/> --><Scenes>' + ($scene * $Scenes) + '</Scenes></Tour>'
}

function New-Workbook([string]$Path, $Parts) {
    [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Path))
    $file = [System.IO.File]::Create($Path)
    $zip = [System.IO.Compression.ZipArchive]::new($file, 'Create')
    foreach ($name in $Parts.Keys) {
        $stream = $zip.CreateEntry($name, 'Fastest').Open()
        foreach ($piece in $Parts[$name]) {
            $bytes = $piece.Text
            if ($bytes -is [string]) { $bytes = Get-Utf8 $bytes }
            for ($times = $piece.Times; $times -gt 0; $times--) {
                $block = $bytes
                if ($block -is [scriptblock]) { $block = Get-Utf8 (& $block) }
                $stream.Write($block, 0, $block.Length)
            }
        }
        $stream.Dispose()
    }
    $zip.Dispose()
    $file.Dispose()
}

function Get-Piece($Text, [int]$Times = 1) { [pscustomobject]@{ Text = $Text; Times = $Times } }

function Get-PeakMegabytes {
    foreach ($line in [System.IO.File]::ReadAllLines('/proc/self/status')) {
        if ($line.StartsWith('VmHWM:')) { return [long]($line -replace '[^0-9]') / 1024 }
    }
}

$runspace = [runspacefactory]::CreateRunspace()
$runspace.Open()

function Measure-Search([string]$Folder, [int]$Seconds) {
    [System.GC]::Collect(2, [System.GCCollectionMode]::Aggressive, $true, $true)
    [System.IO.File]::WriteAllText('/proc/self/clear_refs', '5')
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddCommand($findTours).AddParameter('Folder', $Folder)
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $run = $shell.BeginInvoke()
    $hasEnded = $run.AsyncWaitHandle.WaitOne($Seconds * 1000)
    $search = [pscustomobject]@{ HasEnded = $hasEnded; Seconds = $clock.Elapsed.TotalSeconds; Megabytes = Get-PeakMegabytes; Results = @(); Stop = $null }
    if ($hasEnded) {
        try { $search.Results = @($shell.EndInvoke($run)) } catch { $search.Stop = $_.Exception.GetBaseException().Message }
        $shell.Dispose()
    }
    $script:longestSeconds = [Math]::Max($script:longestSeconds, $search.Seconds)
    $script:largestMegabytes = [Math]::Max($script:largestMegabytes, $search.Megabytes)
    $search
}

function Get-BrokenRules($Search, [string[]]$GoodPaths) {
    if (-not $Search.HasEnded) { "the search did not end in $([int]$Search.Seconds) seconds" }
    if ($Search.Megabytes -gt $megabytesOfMemory) { "the search needed $([int]$Search.Megabytes) MB of memory" }
    if ([System.IO.Directory]::GetFileSystemEntries($commandFolder).Count) { 'a command of a file or of a name ran' }
    if ($Search.Stop) { "the search stopped: $($Search.Stop)" }
    foreach ($path in $GoodPaths) {
        $found = @($Search.Results | Where-Object { $_.Path -ceq $path -and $_.Tours -eq 1 -and $_.Scenes -eq 2 -and -not $_.Problem })
        if ($found.Count -ne 1) { "the good workbook was not found: $path" }
    }
}

function Stop-AfterEndlessSearch($Search) {
    if ($Search.HasEnded) { return }
    Write-Output 'The test ends here, because the search still runs.'
    [Console]::Out.Flush()
    [System.Environment]::Exit(1)
}

[void][System.IO.Directory]::CreateDirectory($commandFolder)
[System.Environment]::CurrentDirectory = $commandFolder
$runspace.SessionStateProxy.Path.SetLocation($commandFolder) | Out-Null
$goodPaths = "$root/1/good.xlsx", "$root/3/good.xlsx"
foreach ($path in $goodPaths) { New-Workbook $path @{ $tourName = Get-Piece (Get-TourXml 2) } }
$changedFolder = "$root/2 [x]"
[void][System.IO.Directory]::CreateDirectory($changedFolder)

function Test-Workbook([string]$Name, [string]$Path, [int]$Seconds, [string]$Expected) {
    if ($Name -notlike $Only) {
        [System.IO.File]::Delete($Path)
        return
    }
    $search = Measure-Search $root $Seconds
    $reasons = @(Get-BrokenRules $search $goodPaths)
    $found = @($search.Results | Where-Object { $_.Path -ceq $Path })
    $actual = if ($found.Count -eq 0) { 'no object' } else { ($found | ForEach-Object { "$($_.Tours)|$($_.Scenes)|$($_.Problem)" }) -join ' + ' }
    if ($search.HasEnded -and $actual -cne $Expected) { $reasons += "expected: $Expected"; $reasons += "actual:   $($actual.Substring(0, [Math]::Min($actual.Length, 300)))" }
    if ($reasons) { Write-Failure $Name $reasons } else { Write-Output "ok    $Name" }
    Stop-AfterEndlessSearch $search
    [System.IO.File]::Delete($Path)
}

$path = "$changedFolder/m.xlsx"
$tourStart = '<Tour xmlns="http://microsoft.data.visualization.engine.tours/1.0">'
$tourEnd = '</Tour>'

$randomDigits = [System.Random]::new($Seed)

function Get-ManyDifferent([string]$Pattern) {
    $bytes = [byte[]]::new(500000)
    $randomDigits.NextBytes($bytes)
    [regex]::Replace([System.Convert]::ToHexString($bytes), '.{8}', $Pattern)
}

New-Workbook $path @{ $tourName = Get-Piece (Get-TourXml 1) }
$bytes = [System.IO.File]::ReadAllBytes($path)
$bytes[[System.BitConverter]::ToInt32($bytes, $bytes.Length - 6)]++
[System.IO.File]::WriteAllBytes($path, $bytes)
Test-Workbook 'a damaged list of the parts' $path $secondsForSmallFile '||not read: the ZIP file is damaged'

function New-WorkbookWithLongList([string]$Path, [int]$Parts) {
    New-Workbook $Path @{ ('customXml/item' + '0' * 60000 + '1.xml') = Get-Piece 'x' }
    $bytes = [System.IO.File]::ReadAllBytes($Path)
    $end = $bytes.Length - 22
    $start = [System.BitConverter]::ToInt32($bytes, $end + 16)
    $size = $end - $start
    [System.BitConverter]::GetBytes([int16]$Parts).CopyTo($bytes, $end + 8)
    [System.BitConverter]::GetBytes([int16]$Parts).CopyTo($bytes, $end + 10)
    [System.BitConverter]::GetBytes([int]($size * $Parts)).CopyTo($bytes, $end + 12)
    $file = [System.IO.File]::Create($Path)
    $file.Write($bytes, 0, $start)
    for ($part = 0; $part -lt $Parts; $part++) { $file.Write($bytes, $start, $size) }
    $file.Write($bytes, $end, 22)
    $file.Dispose()
}

New-WorkbookWithLongList $path 2200
Test-Workbook 'a very long list of the parts' $path $secondsForSmallFile '||not read: the list of the parts is too long'

New-Workbook $path @{ $tourName = @((Get-Piece "$tourStart<a"), (Get-Piece { Get-ManyDifferent ' a$0=""' } 24), (Get-Piece "/>$tourEnd")) }
Test-Workbook 'an element with 3,000,000 attributes' $path $secondsForSmallFile '0|0|not read: customXml/item1.xml is too complex'

function Test-LargePart([string]$Name, [int]$Seconds, [string]$Expected, [string]$Start, [string]$Text, [int]$Times, [string]$End) {
    New-Workbook $path @{ $tourName = @((Get-Piece "$tourStart$Start"), (Get-Piece ($Text * 1000000) $Times), (Get-Piece "$End$tourEnd")) }
    Test-Workbook $Name $path $Seconds $Expected
}

$tooComplex = '0|0|not read: customXml/item1.xml is too complex'
Test-LargePart '20,000,000 elements inside each other' $secondsForSmallFile $tooComplex '' '<a>' 20 ''
Test-LargePart 'a name of 280,000,000 letters' $secondsForLargeFile $tooComplex '<' 'a' 280 '/>'
Test-LargePart 'a value of 280,000,000 letters' $secondsForLargeFile $tooComplex '<a b="' 'a' 280 '"/>'
Test-LargePart 'a CDATA section of 280,000,000 letters' $secondsForLargeFile $tooComplex '<![CDATA[' 'a' 280 ']]>'
Test-LargePart 'a comment of 280,000,000 letters' $secondsForLargeFile '1|0|' '<!--' 'a' 280 '-->'
Test-LargePart 'a processing instruction of 280,000,000 letters' $secondsForLargeFile '1|0|' '<?a ' 'a' 280 '?>'
Test-LargePart 'a text of 280,000,000 letters' $secondsForLargeFile '1|0|' '<a>' 'a' 280 '</a>'
Test-LargePart '6,000,000 scenes' $secondsForSmallFile '1|6000000|' '' '<Scene/>' 6 ''

New-Workbook $path @{ $tourName = @((Get-Piece $tourStart), (Get-Piece { Get-ManyDifferent '<a$0/>' } 128), (Get-Piece $tourEnd)) }
Test-Workbook '16,000,000 elements with different names' $path $secondsForLargeFile $tooComplex

mkfifo $path
Test-Workbook 'a named pipe' $path $secondsForSmallFile '||not read: the file is not a ZIP file, so it is not a workbook'

$unusualNames = @(
    'a [1].xlsx', '[b.xlsx', 'c].xlsx', "d'q.xlsx", 'e"q.xlsx', "f`nline.xlsx", "g`r.xlsx", 'h$(touch hit).xlsx', 'i;touch hit;.xlsx', 'j`touch hit`.xlsx', 'k&touch hit&.xlsx',
    "l'; New-Item hit; '.xlsx", 'm$(New-Item hit).xlsx', 'n|New-Item hit|.xlsx', 'o*?.xlsx', 'p\back.xlsx', '-Recurse.xlsx', '~.xlsx', ' q .xlsx', '{0}%s.xlsx', '.xlsx', 'env:r.xlsx',
    's::t.xlsx', '=1+1.xlsx', "$([char]0xD83D)$([char]0xDE00).xlsx", "$([char]0x202E)u.xlsx", ('v' * 250 + '.xlsx')
)

function Test-UnusualNames {
    $folder = '/tmp/names'
    $good = [System.IO.File]::ReadAllBytes($goodPaths[0])
    $longFolder = $folder + ('/' + 'd' * 200) * 19
    $paths = @($unusualNames | ForEach-Object { "$folder/$_"; "$folder/folder $($_.Substring(0, [Math]::Min($_.Length, 200)))/good.xlsx" }) + "$longFolder/good.xlsx"
    foreach ($path in $paths) {
        [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($path))
        [System.IO.File]::WriteAllBytes($path, $good)
    }
    foreach ($link in @{ 'link.xlsx' = $goodPaths[0]; 'broken link.xlsx' = '/tmp/absent'; 'circle.xlsx' = "$folder/circle.xlsx"; 'link to a folder' = $folder }.GetEnumerator()) {
        [void][System.IO.File]::CreateSymbolicLink("$folder/$($link.Key)", $link.Value)
    }
    $search = Measure-Search $folder $secondsForSmallFile
    $reasons = @(Get-BrokenRules $search $paths)
    $links = ($search.Results | Where-Object { $_.Path -cnotin $paths } | Sort-Object Path | ForEach-Object { "$([System.IO.Path]::GetFileName($_.Path)):$($_.Problem)" }) -join ' '
    $expectedLinks = ('broken link.xlsx', 'circle.xlsx', 'link.xlsx' | ForEach-Object { "${_}:not read: the file is a symbolic link" }) -join ' '
    if ($links -cne $expectedLinks) { $reasons += "links: $links" }
    $name = "$($paths.Count) unusual names, the longest path with $($paths[-1].Length) letters, and 4 links"
    if ($reasons) { Write-Failure $name $reasons } else { Write-Output "ok    $name" }
    Stop-AfterEndlessSearch $search
}

Test-UnusualNames

$pieces = @(
    '<', '>', '&', '"', '/>', '<!--', '-->', '<![CDATA[', ']]>', '<?', '&amp;', '&#0;', '&#x110000;', '&a;', '<Scene>', '</Scene>', '<Scene/>', '</Tour>', '<Tour>', ' xmlns="u"', ' a="1" a="2"',
    '<!DOCTYPE Tour [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]>', '<!DOCTYPE Tour SYSTEM "file:///etc/hostname">', '$(New-Item hit)', '; touch hit;', "`0", [string][char]0xFFFD, [string][char]0xFEFF
)
$partNames = 'customXml/item1.xml', 'customXml/item2.xml', 'CUSTOMXML/ITEM3.XML', "customXml/item4.xml`n", 'customXml/item99999999999999999999999999.xml', 'customXml/../customXml/item5.xml', '/customXml/item6.xml', 'customXml\item7.xml', '$(New-Item hit)', 'xl/workbook.xml'

function Get-ChangedText([System.Random]$Random, [string]$Text) {
    for ($changes = $Random.Next(1, 6); $changes -gt 0; $changes--) {
        $at = $Random.Next($Text.Length + 1)
        $length = [Math]::Min($Random.Next(1, 40), $Text.Length - $at)
        $Text = switch ($Random.Next(5)) {
            0 { $Text.Remove($at, $length) }
            1 { $Text.Insert($at, $Text.Substring($at, $length)) }
            2 { $Text.Insert($at, $pieces[$Random.Next($pieces.Count)]) }
            3 { $Text.Insert($at, $pieces[$Random.Next($pieces.Count)] * $Random.Next(1, 3000)) }
            4 { $Text.Remove($at, $length).Insert($at, [string][char]$Random.Next(1, 0xD800) * $length) }
        }
    }
    $Text
}

function Get-ChangedBytes([System.Random]$Random, [byte[]]$Bytes, [int]$Start) {
    if ($Bytes.Length -le $Start) { return , $Bytes }
    $list = [System.Collections.Generic.List[byte]]::new($Bytes)
    for ($changes = $Random.Next(1, 9); $changes -gt 0; $changes--) {
        if ($list.Count -le $Start) { break }
        $at = $Random.Next($Start, $list.Count)
        $length = [Math]::Min($Random.Next(1, 60), $list.Count - $at)
        switch ($Random.Next(8)) {
            0 { $list.RemoveRange($at, $length) }
            1 { $list.InsertRange($at, $list.GetRange($at, $length)) }
            2 { $list.RemoveRange($at, $list.Count - $at) }
            3 { $list[$at] = 255 }
            4 { $list[$at] = 0 }
            default { $list[$at] = $Random.Next(256) }
        }
    }
    , $list.ToArray()
}

function New-ChangedWorkbook([System.Random]$Random, [string]$Path) {
    $kind = 'text', 'encoding', 'part names', 'bytes', 'directory'
    $kind = $kind[$Random.Next($kind.Count)]
    $parts = [ordered]@{ 'xl/workbook.xml' = Get-Piece '<workbook/>' }
    for ($number = $Random.Next(1, 4); $number -gt 0; $number--) {
        $text = Get-TourXml $Random.Next(6)
        if ($kind -eq 'text') { $text = Get-ChangedText $Random $text }
        $encodings = [System.Text.Encoding]::UTF8, [System.Text.Encoding]::Unicode, [System.Text.Encoding]::BigEndianUnicode
        $encoding = if ($kind -eq 'encoding') { $encodings[$Random.Next(3)] } else { $encodings[0] }
        $bytes = $encoding.GetBytes($text)
        if ($kind -eq 'encoding') { $bytes = Get-ChangedBytes $Random $bytes 0 }
        $name = if ($kind -eq 'part names') { $partNames[$Random.Next($partNames.Count)] } else { "customXml/item$number.xml" }
        $parts[$name] = Get-Piece $bytes
    }
    New-Workbook $Path $parts
    if ($kind -in 'bytes', 'directory') {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        $directory = [System.BitConverter]::ToInt32($bytes, $bytes.Length - 6)
        [System.IO.File]::WriteAllBytes($Path, (Get-ChangedBytes $Random $bytes $(if ($kind -eq 'directory') { $directory } else { 0 })))
    }
    $kind
}

function Get-Hash([string]$Path) { [System.Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData([System.IO.File]::ReadAllBytes($Path))) }

$goodHashes = ($goodPaths | ForEach-Object { Get-Hash $_ }) -join ' '
$answers = @{}
$kinds = @{}
$changedWorkbooks = 0
for ($number = $First; $number -lt $First + $Count; $number++) {
    $random = [System.Random]::new($Seed + $number)
    $path = "$changedFolder/$($unusualNames[$random.Next($unusualNames.Count)])"
    $kind = New-ChangedWorkbook $random $path
    $hash = Get-Hash $path
    $search = Measure-Search $root $secondsForSmallFile
    $reasons = @(Get-BrokenRules $search $goodPaths)
    $others = @($search.Results | Where-Object { $_.Path -cnotin $goodPaths })
    if ($others.Count -gt 1 -or ($others.Count -eq 1 -and $others[0].Path -cne $path)) { $reasons += 'an object is not for the changed workbook' }
    if ((Get-Hash $path) -cne $hash -or (($goodPaths | ForEach-Object { Get-Hash $_ }) -join ' ') -cne $goodHashes) { $reasons += 'a file has different bytes after the search' }
    if ([System.IO.Directory]::GetFiles($root, '*', 'AllDirectories').Count -ne 3) { $reasons += 'the search made or removed a file' }
    if ($reasons) { Write-Failure "changed workbook $number of the seed $Seed ($kind), again with: -Seed $Seed -First $number -Count 1" $reasons }
    Stop-AfterEndlessSearch $search
    $answer = if ($others.Count -eq 0) { 'no tour' } elseif (-not $others[0].Problem) { 'a tour' } else { $others[0].Problem -replace 'customXml/item[0-9]+\.xml', 'a part' -replace '(?s);.*', '; ...' }
    $answers[$answer] = 1 + $answers[$answer]
    $kinds[$kind] = 1 + $kinds[$kind]
    $changedWorkbooks++
    [System.IO.File]::Delete($path)
}

Write-Output "changed workbooks: $changedWorkbooks, seed $Seed, first number $First"
foreach ($table in $kinds, $answers) { $table.GetEnumerator() | Sort-Object Name | ForEach-Object { Write-Output "      $($_.Value) $($_.Name)" } }
Write-Output ("the longest search: {0:n1} s, the most memory: {1:n0} MB" -f $longestSeconds, $largestMegabytes)
Write-Output "PowerShell $($PSVersionTable.PSVersion), $script:failedCases failed cases"
exit [Math]::Min($script:failedCases, 1)
