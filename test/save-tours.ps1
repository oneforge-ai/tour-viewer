param([string]$Samples, [string]$Pages)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSStyle.OutputRendering = 'PlainText'
Add-Type -AssemblyName System.IO.Compression

$saveTours = Join-Path $PSScriptRoot '../Save-Tours.ps1'
$findTours = Join-Path $PSScriptRoot '../Find-Tours.ps1'
$document = Join-Path $PSScriptRoot '../docs/save-tours.md'
$person = 'Marta Testperson'
$computer = 'testcomputer-77'
$home1 = "/tmp/$person"
$smallPng = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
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

function Assert-Like($Name, [string]$Actual, [string]$Pattern) { Assert-Equal $Name $(if ($Actual -like $Pattern) { $Pattern } else { $Actual }) $Pattern }

function ConvertTo-XmlText([string]$Text) { [System.Security.SecurityElement]::Escape($Text) }

function Get-Png([string]$Mark) { , [byte[]]($smallPng + [System.Text.Encoding]::UTF8.GetBytes($Mark)) }

function Get-Scene([string]$Name = '', $Image = (Get-Png $Name), [string]$Title = '', [string]$Text = '', [string]$Visible = 'true', [string]$Column = "'Sales'[City]") {
    $data = if ($Column) { '<GeoColumn ModelQueryName="' + (ConvertTo-XmlText $Column) + '"/>' }
    $layers = '<?xml version="1.0" encoding="utf-16"?><SerializedLayerManager xmlns="http://microsoft.data.visualization.geo3d/1.0"><LayerDefinition Name="Layer 1">' + $data + '</LayerDefinition><Decorators><Decorator><IsVisible>' + $Visible + '</IsVisible><Label><Title><Text>' + (ConvertTo-XmlText $Title) + '</Text></Title><Description><Text>' + (ConvertTo-XmlText $Text) + '</Text></Description></Label></Decorator></Decorators></SerializedLayerManager>'
    $imageText = if ($Image -is [string]) { $Image } else { [Convert]::ToBase64String($Image) }
    '<Scene Name="' + (ConvertTo-XmlText $Name) + '"><Duration>65000000</Duration><Frame><Image>' + $imageText + '</Image></Frame><LayersContent>' + (ConvertTo-XmlText $layers) + '</LayersContent></Scene>'
}

function Get-Tour([string]$Name, [string[]]$Scenes, [string]$Description = '') {
    '<?xml version="1.0" encoding="utf-16"?><Tour Name="' + (ConvertTo-XmlText $Name) + '" Description="' + (ConvertTo-XmlText $Description) + '" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes>' + ($Scenes -join '') + '</Scenes></Tour>'
}

function Get-Gzip([byte[]]$Bytes) {
    $memory = [System.IO.MemoryStream]::new()
    $gzip = [System.IO.Compression.GZipStream]::new($memory, [System.IO.Compression.CompressionLevel]::Optimal)
    $gzip.Write($Bytes, 0, $Bytes.Length)
    $gzip.Dispose()
    , [byte[]]($memory.ToArray() + [byte[]]::new(500))
}

function Get-PlacePart([string]$Content) {
    '<?xml version="1.0" encoding="utf-16"?><VisualizationLState xmlns="http://microsoft.data.visualization.Client.Excel.LState/1.0"><cg>' + [Convert]::ToBase64String((Get-Gzip ([System.Text.Encoding]::UTF8.GetBytes($Content)))) + '</cg></VisualizationLState>'
}

function Get-Place([string]$Name, [string]$Country, [string]$Latitude = '10.5', [string]$Longitude = '-20.25') {
    '<GeoResolution et="PopulatedPlace" lt="' + $Latitude + '" ln="' + $Longitude + '"><FormattedAddress>' + (ConvertTo-XmlText $Name) + '</FormattedAddress><AddressFields><a/><a>City</a><a>County</a><a>State</a><a/><a>' + (ConvertTo-XmlText $Country) + '</a></AddressFields></GeoResolution>'
}

function New-Workbook([string]$Path, $Parts) {
    [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Path))
    $file = [System.IO.File]::Create($Path)
    $zip = [System.IO.Compression.ZipArchive]::new($file, 'Create')
    foreach ($name in @('xl/workbook.xml') + @($Parts.Keys)) {
        $stream = $zip.CreateEntry($name, 'Fastest').Open()
        $text = if ($name -eq 'xl/workbook.xml') { '<workbook/>' } else { $Parts[$name] }
        $bytes = [System.Text.Encoding]::Unicode.GetBytes([string][char]0xFEFF + $text)
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Dispose()
    }
    $zip.Dispose()
    $file.Dispose()
}

function New-TourWorkbook([string]$Path, [string]$Name = 'T', [string[]]$Scenes = (Get-Scene 'One')) { New-Workbook $Path @{ 'customXml/item1.xml' = Get-Tour $Name $Scenes } }

function Get-Hash([string]$Path) { [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData([System.IO.File]::ReadAllBytes($Path))) }

function Get-Snapshot([string]$Folder) {
    Get-ChildItem -LiteralPath $Folder -Recurse -Force -File -ErrorAction SilentlyContinue | Sort-Object FullName | ForEach-Object {
        "$($_.FullName) $($_.LastWriteTimeUtc.Ticks) $(try { Get-Hash $_.FullName } catch { 'no content' })"
    }
}

function Get-SavedFolder([string]$Output, [string]$Name) { (Get-ChildItem -LiteralPath $Output -Directory | Where-Object { $_.Name -match "^$([regex]::Escape($Name))-[0-9]+$" }).FullName }

function Get-Page([string]$Output) { [System.IO.File]::ReadAllText("$Output/index.html") }

function Get-Missing([string]$Output) { @(Import-Csv -LiteralPath "$Output/not-saved.csv" | ForEach-Object { "$($_.File)|$($_.Reason)" }) }

function Get-ErrorText([scriptblock]$Command) { try { [void](& $Command); 'no error' } catch { $_.Exception.Message } }

$share = "$home1/share"
$saved = "$home1/saved"
New-Workbook "$share/Sales 2024.xlsx" ([ordered]@{
    'customXml/item10.xml' = Get-Tour 'Stores' (Get-Scene 'Last')
    'customXml/item2.xml' = Get-Tour 'Sales' @((Get-Scene 'Start' (Get-Png 'a') 'Our sales' "First line`nSecond, ""line"""), (Get-Scene '' (Get-Png 'b') 'Hidden' 'Hidden' 'false' '')) 'The sales of one year'
    'customXml/item3.xml' = Get-PlacePart ('<x>' + (Get-Place 'Ulm, B' 'Germany' '48.4') + (Get-Place 'Hue' 'Vietnam') + (Get-Place 'Hue' 'Vietnam') + (Get-Place 'Nowhere' 'X' '91') + (Get-Place 'Nowhere' 'X' 'NaN') + '</x>')
    'customXml/item4.xml' = '<other/>'
})
New-TourWorkbook "$share/north/Budget.xlsx" 'North'
New-TourWorkbook "$share/south/Budget.xlsx" 'South'
New-TourWorkbook "$share/south/budget.xlsx" 'Small letters'
New-TourWorkbook "$share/binary.xlsb" 'Binary'
New-Workbook "$share/no tour.xlsx" @{}
New-Workbook "$share/no scene.xlsx" @{ 'customXml/item1.xml' = Get-Tour 'Empty' @() "Hier steht eine Beschreibung f$([char]0xFC)r die Tour." }
[System.IO.File]::WriteAllBytes("$share/damaged.xlsx", [System.IO.File]::ReadAllBytes("$share/Sales 2024.xlsx")[0..299])
[System.IO.File]::WriteAllBytes("$share/password.xlsx", [byte[]](0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0))
New-Workbook "$share/half.xlsx" ([ordered]@{ 'customXml/item1.xml' = (Get-Tour 'Cut' (Get-Scene 'x')).Replace('</Tour>', ''); 'customXml/item2.xml' = Get-Tour 'Whole' (Get-Scene 'y') })
New-TourWorkbook "$share/pictures.xlsx" 'Pictures' @((Get-Scene 'none' ''), (Get-Scene 'not base64' '!!'), (Get-Scene 'not PNG' ([System.Text.Encoding]::UTF8.GetBytes('<html><script>1</script></html>' * 3))), (Get-Scene 'good'), '<Scene><LayersContent>&lt;x</LayersContent></Scene>')
$widePng = Get-Png 'wide'
$widePng[17] = 1
New-TourWorkbook "$share/wide.xlsx" 'Wide' (Get-Scene 'wide' $widePng)
New-Workbook "$share/places.xlsx" ([ordered]@{ 'customXml/item1.xml' = Get-Tour 'P' (Get-Scene 'One'); 'customXml/item2.xml' = '<VisualizationLState><cg>AAAA</cg></VisualizationLState>' })
New-TourWorkbook "$share/closed file.xlsx"
New-TourWorkbook "$share/closed folder/unseen.xlsx"
chmod 000 "$share/closed file.xlsx" "$share/closed folder"
$env:USER = $env:USERNAME = $env:LOGNAME = $person
$env:COMPUTERNAME = $env:HOSTNAME = $computer

$readable = { Get-ChildItem -LiteralPath $share -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object Name -ne 'closed file.xlsx' | ForEach-Object { "$($_.FullName) $($_.LastWriteTimeUtc.Ticks) $(Get-Hash $_.FullName)" } }
$sourceBefore = & $readable
$result = & $saveTours $share $saved
Assert-Equal 'the result of a run' "$($result.Pictures) $($result.SomethingMissing) $($result.Page -ceq "$saved/index.html") $($result.MissingList -ceq "$saved/not-saved.csv")" '10 8 True True'
Assert-Equal 'the four numbers' $result.Workbooks '14 read: 10 saved, 1 with no tour, 3 not saved'
Assert-Equal 'the last line of the output has the four numbers' ($result | Out-String).Trim().Split("`n")[-1].Trim() 'Workbooks        : 14 read: 10 saved, 1 with no tour, 3 not saved'
Assert-Equal 'no workbook changed' ((& $readable) -join "`n") ($sourceBefore -join "`n")

$sales = Get-SavedFolder $saved 'Sales 2024'
Assert-Equal 'the files of one workbook' ((Get-ChildItem -LiteralPath $sales | Sort-Object Name).Name -join ' ') 'places.csv scenes.csv tour1-scene1.png tour1-scene2.png tour2-scene1.png'
Assert-Equal 'each picture has the bytes of the workbook' ((('tour1-scene1', 'a'), ('tour1-scene2', 'b'), ('tour2-scene1', 'Last') | ForEach-Object { [Convert]::ToHexString([System.IO.File]::ReadAllBytes("$sales/$($_[0]).png")) -ceq [Convert]::ToHexString((Get-Png $_[1])) }) -join ' ') 'True True True'
$rows = Import-Csv -LiteralPath "$sales/scenes.csv"
Assert-Equal 'the scenes as CSV' (($rows | ForEach-Object { $_.PSObject.Properties.Value -join '|' }) -join ' + ') "1|Sales|The sales of one year|1|Start|Our sales`nFirst line`nSecond, ""line""|6.5|tour1-scene1.png|yes + 1|Sales|The sales of one year|2|||6.5|tour1-scene2.png|no + 2|Stores||1|Last||6.5|tour2-scene1.png|yes"
Assert-Equal 'the places as CSV: no second copy, and no place that is not on the earth' ((Import-Csv -LiteralPath "$sales/places.csv" | ForEach-Object { $_.PSObject.Properties.Value -join '|' }) -join ' + ') 'Ulm, B|City|County|State||Germany|PopulatedPlace|48.4|-20.25 + Hue|City|County|State||Vietnam|PopulatedPlace|10.5|-20.25'
Assert-Equal 'the number at the end of each folder counts up, so three workbooks with the same name have three folders' "$(@(Get-ChildItem -LiteralPath $saved -Directory | Where-Object Name -Like 'budget-*').Count) | $((Get-ChildItem -LiteralPath $saved -Directory | ForEach-Object { [int]($_.Name -split '-')[-1] } | Sort-Object) -join ' ')" '3 | 1 2 3 4 5 6 7 8 9 10'
Assert-Equal 'a tour with no scene, with the sample text of Excel' ([System.IO.File]::ReadAllLines("$(Get-SavedFolder $saved 'no scene')/scenes.csv")[1]) '1,"Empty","",,"","",,"",""'

$missing = Get-Missing $saved
Assert-Equal 'the list of what is missing' (($missing | ForEach-Object { $_ -replace "'[^']*'", 'PATH' }) -join "`n") (@(
    'closed file.xlsx|Permission denied'
    'closed folder|Access to the path PATH is denied.'
    'damaged.xlsx|the ZIP file is damaged'
    'half.xlsx|customXml/item1.xml is damaged'
    'password.xlsx|the file has a password, or it is an old .xls file'
    'pictures.xlsx|tour 1, scene 1: the workbook holds no picture; tour 1, scene 2: the picture is damaged; tour 1, scene 3: the picture is not a PNG file; tour 1, scene 5: the workbook holds no picture; tour 1, scene 5: the texts are damaged'
    'places.xlsx|the saved places: customXml/item2.xml is damaged'
    'wide.xlsx|tour 1, scene 1: the picture has a side of more than 2048 pixels'
) -join "`n")
$page = Get-Page $saved
Assert-Equal 'the page names each file of the list' (@('closed file.xlsx', 'closed folder', 'damaged.xlsx', 'half.xlsx', 'password.xlsx', 'pictures.xlsx' | Where-Object { $page.Contains("<td><bdi>$_</bdi></td>") }).Count) 6
Assert-Equal 'the page has the four numbers' $page.Contains('<p>Workbooks: 14 read: 10 saved, 1 with no tour, 3 not saved.</p>') True
Assert-Equal 'each link of the page names a file of the result' (@([regex]::Matches($page, '(?:href|src)="([^"#][^"]*)"') | Where-Object { -not (Test-Path -LiteralPath "$saved/$([uri]::UnescapeDataString($_.Groups[1].Value))" -PathType Leaf) }).Count) 0

$names = Get-ChildItem -LiteralPath $saved -Recurse -Force | ForEach-Object { $_.FullName.Substring($saved.Length) }
$texts = Get-ChildItem -LiteralPath $saved -Recurse -Force -File | ForEach-Object { [System.IO.File]::ReadAllText($_.FullName) }
$private = @('Marta', 'Testperson', $computer, [Environment]::MachineName, '/tmp', $home1, 'share/') | Where-Object { $word = $_; @($names) + @($texts) | Where-Object { $_.IndexOf($word, [StringComparison]::OrdinalIgnoreCase) -ge 0 } }
Assert-Equal 'no name of the person or the computer, and no path above the folder' ($private -join ', ') ''

$other = "$home1/other"
$new = "$home1/new"
New-TourWorkbook "$other/one.xlsx"
New-TourWorkbook "$other/deep/two.xlsx"
$outside = "$home1/outside"
[void](New-Item -ItemType Directory -Path $outside)
[System.IO.File]::WriteAllText("$outside/page.html", 'my page')
$names = [ordered]@{
    'a file' = { [System.IO.File]::WriteAllText($new, 'my file') }
    'an empty folder' = { [void](New-Item -ItemType Directory -Path $new) }
    'a full folder' = { New-TourWorkbook "$new/plan.xlsx" }
    'the result of an earlier run' = { [void](& $saveTours $other $new) }
    'a link to a folder' = { [void](New-Item -ItemType SymbolicLink -Path $new -Value $outside) }
    'a link to a file' = { [void](New-Item -ItemType SymbolicLink -Path $new -Value "$outside/page.html") }
    'a link to nothing' = { [void](New-Item -ItemType SymbolicLink -Path $new -Value "$home1/absent") }
}
foreach ($name in $names.Keys) {
    & $names[$name]
    foreach ($form in $new, "$new/") {
        $before = Get-Snapshot $home1
        $namesBefore = (Get-ChildItem -LiteralPath $home1 -Recurse -Force -ErrorAction SilentlyContinue).FullName
        Assert-Equal "$name with the name of the output folder: a clear text" (Get-ErrorText { & $saveTours $other $form }) "Something with the name of the output folder exists. Nothing is written. Each run makes a new folder, so give a new name: $new"
        Assert-Equal "$name with the name of the output folder: nothing is written" ((Get-Snapshot $home1) -join "`n") ($before -join "`n")
        Assert-Equal "$name with the name of the output folder: no new name" ((Get-ChildItem -LiteralPath $home1 -Recurse -Force -ErrorAction SilentlyContinue).FullName -join "`n") ($namesBefore -join "`n")
    }
    Remove-Item -LiteralPath $new -Recurse
}
$before = Get-Snapshot $other
Assert-Like 'the folder with the workbooks as the output folder' (Get-ErrorText { & $saveTours $other $other }) 'Something with the name of the output folder exists. Nothing is written.*'
Assert-Equal 'nothing is written into the folder with the workbooks' ((Get-Snapshot $other) -join "`n") ($before -join "`n")
Assert-Equal 'a folder that does not exist' (Get-ErrorText { & $saveTours "$other/absent" "$home1/never" }) "This is not a folder: $other/absent"

$inside = "$home1/inside"
New-TourWorkbook "$inside/one.xlsx"
New-TourWorkbook "$inside/deep/two.xlsx"
$before = Get-Snapshot $inside
$runs = foreach ($place in 'result', 'deep/result.xlsx', 'new/result') { & $saveTours $inside "$inside/$place" }
Assert-Equal 'an output folder in the folder with the workbooks, three times' ($runs.Workbooks -join ' | ') ((@('2 read: 2 saved, 0 with no tour, 0 not saved') * 3) -join ' | ')
Assert-Equal 'each of the three runs changes no file that was there' (@($before | Where-Object { $_ -cnotin (Get-Snapshot $inside) }).Count) 0

$waiting = "$home1/waiting"
$tools = "$home1/slow tools"
New-TourWorkbook "$waiting/a.xlsx" 'A'
New-TourWorkbook "$waiting/b.xlsx" 'B'
New-TourWorkbook "$waiting/c.xlsx" 'C'
Copy-Item -LiteralPath "$waiting/b.xlsx" -Destination "$home1/b.xlsx"
& $findTours $waiting | Sort-Object Path | Export-Csv "$home1/waiting.csv" -NoTypeInformation -Encoding utf8
Remove-Item -LiteralPath "$waiting/b.xlsx"
mkfifo "$waiting/b.xlsx"
function Start-WaitingRun([string]$Output) {
    $command = "`$ProgressPreference = 'SilentlyContinue'; & '$saveTours' '$waiting' '$Output' -List '$home1/waiting.csv'"
    $process = Start-Process pwsh -ArgumentList '-NoProfile', '-EncodedCommand', ([Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($command))) -PassThru -RedirectStandardOutput "$home1/waiting out.txt" -RedirectStandardError "$home1/waiting error.txt"
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not (Test-Path -LiteralPath "$Output/a-1/scenes.csv") -and $watch.Elapsed.TotalSeconds -lt 60) { Start-Sleep -Milliseconds 50 }
    Start-Sleep -Milliseconds 300
    $process
}
$process = Start-WaitingRun "$home1/stopped"
$process.Kill()
$process.WaitForExit()
Assert-Equal 'a run that somebody stops in the middle leaves no page' ((Get-ChildItem -LiteralPath "$home1/stopped" -Recurse -File | ForEach-Object { $_.FullName.Substring("$home1/stopped/".Length) } | Sort-Object) -join ' ') 'a-1/scenes.csv a-1/tour1-scene1.png'
$before = Get-Snapshot "$home1/stopped"
Assert-Like 'the next run does not use the folder of the stopped run' (Get-ErrorText { & $saveTours $other "$home1/stopped" }) 'Something with the name of the output folder exists. Nothing is written.*'
Assert-Equal 'the folder of the stopped run stays the same' ((Get-Snapshot "$home1/stopped") -join "`n") ($before -join "`n")
Assert-Equal 'the next run with a new folder is complete' "$((& $saveTours $other "$home1/after the stop").Workbooks) $(Test-Path -LiteralPath "$home1/after the stop/index.html")" '2 read: 2 saved, 0 with no tour, 0 not saved True'

$met = "$home1/met"
$process = Start-WaitingRun $met
[System.IO.File]::WriteAllText("$met/index.html", 'my page')
[void](New-Item -ItemType SymbolicLink -Path "$met/b-2" -Value $outside)
[void](New-Item -ItemType SymbolicLink -Path "$met/c-3" -Value "$home1/absent")
bash -c 'cat "$1" > "$2"' - "$home1/b.xlsx" "$waiting/b.xlsx"
$process.WaitForExit()
Remove-Item -LiteralPath "$waiting/b.xlsx"
Assert-Equal 'a file and two links that come during the run: the page of the user stays, and the run ends with an error' "$([System.IO.File]::ReadAllText("$met/index.html")) $($process.ExitCode)" 'my page 1'
Assert-Equal 'the script writes nothing through the two links' "$((Get-ChildItem -LiteralPath $outside).Name) $(Test-Path -LiteralPath "$home1/absent")" 'page.html False'
Assert-Equal 'the list names the two workbooks, with no path above the folder' ((Get-Missing $met) -replace '"|''', '' -replace '\|.*(\./[bc]-[23]).*', '|$1' -join ' ') 'b.xlsx|./b-2 c.xlsx|./c-3'

$cut = "$home1/cut"
$cutPng = [byte[]]$smallPng[0..44]
New-TourWorkbook "$cut/cut.xlsx" '-1' @((Get-Scene 'whole'), (Get-Scene 'cut' $cutPng))
$result = & $saveTours $cut "$home1/cut out"
$cutFolder = Get-SavedFolder "$home1/cut out" 'cut'
Assert-Equal 'a picture with no end is saved, and the list names it' "$($result.Workbooks) | $(Get-Missing "$home1/cut out") | $([Convert]::ToHexString([System.IO.File]::ReadAllBytes("$cutFolder/tour1-scene2.png")) -ceq [Convert]::ToHexString($cutPng))" '1 read: 1 saved, 0 with no tour, 0 not saved | cut.xlsx|tour 1, scene 2: the end of the picture is absent | True'
Assert-Equal 'a text that Excel can read as a formula has a mark' (Import-Csv -LiteralPath "$cutFolder/scenes.csv")[0].Tour "'-1"

$result = & {
    Push-Location -LiteralPath $home1
    try { & $saveTours './other/../other/' './relative/../relative/' } finally { Pop-Location }
}
Assert-Equal 'relative paths' "$($result.Workbooks) $($result.Page)" "2 read: 2 saved, 0 with no tour, 0 not saved $home1/relative/index.html"

& $findTours $other | Where-Object Path -Like '*two*' | Export-Csv "$home1/list.csv" -NoTypeInformation -Encoding utf8
$result = & $saveTours $other "$home1/from list" -List "$home1/list.csv"
Assert-Equal 'the four numbers with a list' $result.Workbooks '1 read: 1 saved, 0 with no tour, 0 not saved'
Assert-Equal 'the list of Find-Tours.ps1' (Get-ChildItem -LiteralPath "$home1/from list" -Directory).Name 'two-1'
@(Import-Csv "$home1/list.csv") * 2 | Export-Csv "$home1/twice.csv" -NoTypeInformation -Encoding utf8
Assert-Equal 'a list that names a workbook two times' "$((& $saveTours $other "$home1/from twice" -List "$home1/twice.csv").Workbooks) $((Get-ChildItem -LiteralPath "$home1/from twice" -Directory).Name)" '1 read: 1 saved, 0 with no tour, 0 not saved two-1'
Move-Item -LiteralPath "$other/deep/two.xlsx" -Destination "$home1/two.xlsx"
& $findTours $other | Export-Csv "$home1/later.csv" -NoTypeInformation -Encoding utf8
Import-Csv "$home1/list.csv" | Export-Csv "$home1/later.csv" -NoTypeInformation -Encoding utf8 -Append
$result = & $saveTours $other "$home1/gone" -List "$home1/later.csv"
Assert-Equal 'a workbook that is gone after the search does not stop the run' "$($result.Workbooks) $(Get-Missing "$home1/gone")" "2 read: 1 saved, 0 with no tour, 1 not saved deep/two.xlsx|Could not find file 'deep/two.xlsx'."
Move-Item -LiteralPath "$home1/two.xlsx" -Destination "$other/deep/two.xlsx"
Assert-Like 'a list with a path that is not in the folder' (Get-ErrorText { & $saveTours $share "$home1/never" -List "$home1/list.csv" }) 'The list names a path that is not in the folder*'
[System.IO.File]::WriteAllText("$home1/wrong.csv", "Name`nx`n")
Assert-Like 'a CSV file that is no list' (Get-ErrorText { & $saveTours $other "$home1/never" -List "$home1/wrong.csv" }) 'The list is not a result of Find-Tours.ps1*'
Assert-Equal 'a run that stops makes no output folder' (Test-Path -LiteralPath "$home1/never") False

chmod 700 "$share/closed file.xlsx" "$share/closed folder"
$hostile = "$home1/hostile/in [1]"
$hostileOutput = "$home1/hostile/out [1]"
$code = '<img src=x onerror="globalThis.hostile=1"><script>globalThis.hostile=1</script>'
$hostileNames = '../../x', 'CON', 'a:b', '/etc/x', '..', 'C:\x', ('n' * 300), $code, '"><svg onload=globalThis.hostile=1>', '=1+1', '$(Remove-Item x)', "a`r`n<b>", '&lt;b&gt;', '</style></title>'
$number = 0
foreach ($name in $hostileNames) {
    $number++
    New-Workbook "$hostile/names $number.xlsx" ([ordered]@{ 'customXml/item1.xml' = Get-Tour $name (Get-Scene $name (Get-Png $name) $name $name) $name; 'customXml/item2.xml' = Get-PlacePart ('<x>' + (Get-Place $name $name) + '</x>'); '../../customXml/item3.xml' = Get-Tour 'outside' (Get-Scene) })
}
$fileNames = 'CON.xlsx', 'CON.x.xlsx', 'a:b.xlsx', ('f' * 250 + '.xlsx'), '<img src=x onerror=globalThis.hostile=1>.xlsx', '..xlsx', ' .xlsx', '-Force.xlsx', '$(Remove-Item x).xlsx', "'; exit '.xlsx", '..\..\x.xlsx', "line`nbreak.xlsx", '=1+1.xlsx', '%2e%2e%2f.xlsx', ([string][char]0x65E5 + [char]0x672C + '.xlsx')
foreach ($name in $fileNames) { New-TourWorkbook "$hostile/$name" }
$longFolder = $hostile
1..8 | ForEach-Object { $longFolder += '/' + ('d' * 200) }
New-TourWorkbook "$longFolder/long.xlsx"
$before = Get-Snapshot $home1
$otherNames = (Get-ChildItem -LiteralPath '/tmp', $PWD.Path -Force).Name -join ' '
$result = & $saveTours $hostile $hostileOutput
$after = Get-Snapshot $home1
Assert-Equal 'each workbook with a hostile name is saved' "$($result.Workbooks) $($result.SomethingMissing)" "$($hostileNames.Count + $fileNames.Count + 1) read: $($hostileNames.Count + $fileNames.Count + 1) saved, 0 with no tour, 0 not saved 0"
$newFiles = Compare-Object $before $after | ForEach-Object { $_.InputObject -replace ' \d+ [0-9A-F]{64}$', '' }
Assert-Equal 'no file outside the output folder' (@($newFiles | Where-Object { -not $_.StartsWith("$hostileOutput/") }) -join ', ') ''
Assert-Equal 'no new name in the folders above it' ((Get-ChildItem -LiteralPath '/tmp', $PWD.Path -Force).Name -join ' ') $otherNames
$safeName = '^((?!(CON|PRN|AUX|NUL)[./])[\p{L}\p{M}\p{N} _-]{1,40}-[0-9]+/(tour[0-9]+-scene[0-9]+\.png|scenes\.csv|places\.csv)|index\.html|not-saved\.csv)$'
Assert-Equal 'each name in the output folder is safe on Windows' (@($newFiles | ForEach-Object { $_.Substring($hostileOutput.Length + 1) } | Where-Object { $_ -notmatch $safeName }) -join ', ') ''
$page = Get-Page $hostileOutput
Assert-Equal 'the page has no element from a text' ([regex]::Matches($page, '<(script|svg|b|img src=x)\b').Count) 0
Assert-Equal 'the page has the code as text' $page.Contains("<bdi>$([System.Net.WebUtility]::HtmlEncode($code))</bdi>") True
$formulas = foreach ($file in Get-ChildItem -LiteralPath $hostileOutput -Recurse -Filter '*.csv') { Import-Csv -LiteralPath $file.FullName | ForEach-Object { $_.PSObject.Properties | Where-Object { $_.Name -notin 'Latitude', 'Longitude' -and $_.Value -match '^[=+@-]' } } }
Assert-Equal 'no cell starts a formula' @($formulas).Count 0
$heavy = "$home1/heavy"
$limits = [ordered]@{
    'deep.xlsx' = @{ 'customXml/item1.xml' = '<Tour Name="Deep" xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes><Scene><Frame><Image>' + ('<a>' * 1300000) + ('</a>' * 1300000) + '</Image></Frame></Scene></Scenes></Tour>' }
    'comments.xlsx' = @{ 'customXml/item1.xml' = ('<?a?>' * 400) + '<Other/>' }
    'large.xlsx' = [ordered]@{ 'customXml/item1.xml' = (Get-Tour 'Large' (Get-Scene 'x')) + (' ' * 10000000); 'customXml/item2.xml' = Get-Tour 'Small' (Get-Scene 'y') }
    'many scenes.xlsx' = @{ 'customXml/item1.xml' = Get-Tour 'Many' ('<Scene/>' * 2001) }
    'packed places.xlsx' = [ordered]@{ 'customXml/item1.xml' = Get-Tour 'P' (Get-Scene 'z'); 'customXml/item2.xml' = Get-PlacePart ('<x>' + (' ' * 20000001) + '</x>') }
}
foreach ($name in $limits.Keys) { New-Workbook "$heavy/$name" $limits[$name] }
New-TourWorkbook "$heavy/z last.xlsx" 'Last'
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$output = pwsh -NoProfile -Command "`$ProgressPreference = 'SilentlyContinue'; (& '$saveTours' '$heavy' '$home1/heavy out').Workbooks"
Assert-Equal 'workbooks that are too deep, too large, or too long do not stop the run' "$output $($watch.Elapsed.TotalSeconds -lt 120)" '6 read: 5 saved, 1 with no tour, 0 not saved True'
$missing = if (Test-Path -LiteralPath "$home1/heavy out/not-saved.csv") { Get-Missing "$home1/heavy out" }
Assert-Equal 'the list names each limit' (($missing | ForEach-Object { $_ -replace '(tour 1, scene [0-9]+: the workbook holds no picture(; )?){9,}', 'EACH SCENE; ' }) -join "`n") (@(
    'deep.xlsx|tour 1, scene 1: the workbook holds no picture'
    'large.xlsx|customXml/item1.xml is larger than 20 MB'
    'many scenes.xlsx|EACH SCENE; tour 1: the scenes after scene 2000'
    'packed places.xlsx|the saved places: customXml/item2.xml is larger than 20 MB'
) -join "`n")

$many = "$home1/many"
foreach ($number in 1..1000) {
    $path = "$many/folder $($number % 20)/file $number.xlsx"
    if ($number -le 29) { New-TourWorkbook $path "Tour $number" } elseif ($number % 10 -eq 0) { [System.IO.File]::WriteAllText(($path -replace 'xlsx$', 'txt'), 'x') } else { New-Workbook $path @{ 'customXml/item1.xml' = '<other/>' } }
}
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$result = & $saveTours $many "$home1/many out"
Assert-Equal '1,000 files, 29 of them with a tour' "$($result.SomethingMissing) $($result.Workbooks)" '0 902 read: 29 saved, 873 with no tour, 0 not saved'
Write-Output "      $([Math]::Round($watch.Elapsed.TotalSeconds, 1)) seconds"

$source = [System.IO.File]::ReadAllText($saveTours)
Assert-Equal 'the script has only ASCII characters, for Windows PowerShell 5.1' ($source -match '[^\x00-\x7F]') False
$tree = [System.Management.Automation.Language.Parser]::ParseFile($saveTours, [ref]$null, [ref]$null)
$own = $tree.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true).Name
$commands = $tree.FindAll({ param($node) $node -is [System.Management.Automation.Language.CommandAst] }, $true) | ForEach-Object { $_.GetCommandName() } | Where-Object { $_ -and $_ -notin $own } | Sort-Object -Unique
Assert-Equal 'the commands of the script' ($commands -join ' ') 'Add-Type ForEach-Object Get-ChildItem Get-Item Import-Csv Join-Path New-Item New-Object Set-StrictMode Sort-Object Test-Path Where-Object Write-Progress Write-Verbose'
$opened = [regex]::Matches($source, 'System\.IO\.FileStream\((.*)\)') | ForEach-Object { $_.Groups[1].Value }
Assert-Equal 'the script opens a file only to read it, or to make a new one' ($opened -join ' + ') '$Path, ''Open'', ''Read'', ''ReadWrite, Delete'' + $Path, [System.IO.FileMode]::CreateNew'
Assert-Equal 'the script has no command that changes, moves, or deletes a file' ([regex]::Matches($source, '\[System\.IO\.(File|Directory|FileInfo)\]::\w+|\.(Delete|MoveTo|CopyTo)\(|-Force -Path').Value -join ' ') '[System.IO.File]::GetLastWriteTimeUtc [System.IO.Directory]::Exists'
$help = (Get-Help $saveTours -Full | Out-String) -replace '\s+', ' '
Assert-Equal 'the help says that nobody tested the script on Windows' $help.Contains('Nobody tested this script on Windows, and nobody tested it with Windows PowerShell 5.1.') True
$licence = & $saveTours $other "$home1/verbose" -Verbose 4>&1 | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] } | Select-Object -First 1
Assert-Equal 'the verbose line has the licence' "$licence" 'AI agents wrote the code and the tests, and no person read each line. MIT licence, The tour-viewer authors, https://github.com/oneforge-ai/tour-viewer/blob/main/LICENSE'

$exampleShare = '/tmp/example/Shared files'
$exampleOutput = '/tmp/example/Saved tours'
New-Workbook "$exampleShare/Sales 2024.xlsx" ([ordered]@{ 'customXml/item1.xml' = Get-Tour 'Stores' @((Get-Scene 'All stores'), (Get-Scene 'The north')); 'customXml/item2.xml' = Get-PlacePart ('<x>' + (Get-Place 'Ulm' 'Germany') + '</x>') })
New-TourWorkbook "$exampleShare/old/Stores [1].xlsm" 'Old stores'
New-Workbook "$exampleShare/Budget.xlsx" @{}
[System.IO.File]::WriteAllBytes("$exampleShare/Copy of Sales.xlsx", [System.IO.File]::ReadAllBytes("$exampleShare/Sales 2024.xlsx")[0..299])
[System.IO.File]::WriteAllBytes("$exampleShare/Salaries.xlsx", [byte[]](0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0))
$shown = @(
    (& $saveTours $exampleShare $exampleOutput | Out-String).Trim()
    (Get-ChildItem -LiteralPath $exampleOutput -Recurse -File | ForEach-Object { $_.FullName.Substring($exampleOutput.Length + 1) } | Sort-Object) -join "`n"
    [System.IO.File]::ReadAllText("$exampleOutput/not-saved.csv").Trim() -replace "`r", ''
    (Get-ErrorText { & $saveTours $exampleShare $exampleOutput })
) -replace ' +(?=\n|$)', ''
$documented = [regex]::Matches([System.IO.File]::ReadAllText($document), '(?s)```text\n(.*?)\n```') | ForEach-Object { $_.Groups[1].Value }
Assert-Equal 'the outputs of the document are the real outputs' ($documented -join "`n---`n") ($shown -join "`n---`n")
$documentText = [System.IO.File]::ReadAllText($document)
Assert-Equal 'the document says that nobody tested the script on Windows' $documentText.Contains('Nobody tested this script on Windows, and nobody tested it with Windows PowerShell 5.1.') True
Assert-Equal 'the document says what the mark in the CSV files is' $documentText.Contains('A text such as `-1` becomes `''-1`') True

if ($Pages) { Copy-Item -Path "$([WildcardPattern]::Escape($hostileOutput))/*" -Destination $Pages -Recurse }

if ($Samples) {
    $before = Get-Snapshot $Samples
    $result = & $saveTours $Samples "$home1/samples out"
    Assert-Equal 'the 32 public workbooks' "$($result.SomethingMissing) $(@(Get-ChildItem -LiteralPath "$home1/samples out" -Directory).Count) $(@(Get-ChildItem -LiteralPath "$home1/samples out" -Recurse -Filter '*.png').Count)" '0 29 56'
    Assert-Equal 'the four numbers of the public workbooks' $result.Workbooks '32 read: 29 saved, 3 with no tour, 0 not saved'
    Assert-Equal 'the public workbooks have the same hash and time' ((Get-Snapshot $Samples) -join "`n") ($before -join "`n")
}

Write-Output "PowerShell $($PSVersionTable.PSVersion), $script:failedCases failed cases"
exit [Math]::Min($script:failedCases, 1)
