<#
.SYNOPSIS
Saves the tours of Excel 3D Maps from all workbooks in a folder: the pictures, the texts, and the saved places.

.DESCRIPTION
The script searches the folder and all its subfolders with Find-Tours.ps1, which must be in the same folder as this script. It writes one folder for each workbook with a tour, one page index.html that shows all tours, and one list not-saved.csv with each thing that it could not save, and the reason.

It changes no workbook, it does not start Excel, and it sends nothing to a server. Each run saves all tours into a new folder. The script never replaces and never deletes a file.

The script writes index.html last. If this page is absent or not complete, the run did not end. A complete page ends with the sentence "Excel is a trademark of Microsoft."

Nobody tested this script on Windows, and nobody tested it with Windows PowerShell 5.1. The tests use PowerShell 7.5 on Linux. AI agents wrote the code and the tests, and no person read each line.

.PARAMETER Folder
The folder with the workbooks.

.PARAMETER OutputFolder
The folder for the result. The script makes it. If something with this name exists, the script stops and writes nothing.

.PARAMETER List
A CSV file with the result of Find-Tours.ps1 for the same folder. The script then saves only the workbooks in this list, and it does not search the folder.

.EXAMPLE
.\Save-Tours.ps1 'D:\Shared files' 'D:\Saved tours'

.EXAMPLE
.\Save-Tours.ps1 'D:\Shared files' 'D:\Saved tours' -List tours.csv

.LINK
https://github.com/oneforge-ai/tour-viewer/blob/main/docs/save-tours.md
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Folder,

    [Parameter(Mandatory = $true, Position = 1)]
    [string]$OutputFolder,

    [string]$List
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Write-Verbose 'AI agents wrote the code and the tests, and no person read each line. MIT licence, The tour-viewer authors, https://github.com/oneforge-ai/tour-viewer/blob/main/LICENSE'

$PageName = 'index.html'
$NotSavedName = 'not-saved.csv'
$WorkbookExtensions = '.xlsx', '.xlsm', '.xlsb'
$LockFilePrefix = '~$'
$PngEnd = "IEND$([char]0xAE)B$([char]0x60)$([char]0x82)"
$PartPattern = '^customXml/item[0-9]+\.xml$'
$RootPattern = '^\s*(?>(?:(?><\?.*?\?>|<!--.*?-->)\s*)*)<(?:[\w.-]+:)?(?<name>Tour|VisualizationLState)[\s/>]'
$TourNamespaces = 'http://microsoft.data.visualization.engine.tours/*'
$SampleDescriptions = '^(Some description for the tour goes here|Hier steht eine Beschreibung f\u00FCr die Tour\.|\u30C4\u30A2\u30FC\u306E\u8AAC\u660E\u304C\u3053\u3053\u306B\u8868\u793A\u3055\u308C\u307E\u3059|Veuillez d\u00E9crire la visite guid\u00E9e ici)$'
$FormulaStart = '^[\s"\uFEFF]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]'
$ByteOrderMark = [string][char]0xFEFF
$PartLimit = 20000000
$WorkbookLimit = 100000000
$SceneLimit = 2000
$PlaceLimit = 100000
$SceneLettersLimit = 20000000
$TooMuchData = 'is not saved, because the file holds too much data'
$NamedPart = '(^|; )customXml/item'
$PictureSideLimit = 2048
$ShownNameLimit = 300
$ShownTextLimit = 5000
$FolderNameLimit = 40
$TicksPerSecond = 10000000
$SceneColumns = 'Tour number', 'Tour', 'Tour description', 'Scene', 'Scene name', 'Texts', 'Seconds', 'Picture', 'Uses data'
$PlaceColumns = 'Name', 'City', 'County', 'State', 'Postal code', 'Country', 'Kind', 'Latitude', 'Longitude'
$NumberColumns = 'Tour number', 'Scene', 'Seconds', 'Latitude', 'Longitude'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Style = @'
:root { color-scheme: light dark; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 72rem; padding: 1rem; }
h1, h2, h3, td, p, li { overflow-wrap: anywhere; }
h2 { border-top: 1px solid gray; margin-top: 2.5rem; padding-top: 1rem; }
table { border-collapse: collapse; width: 100%; }
th, td { border-bottom: 1px solid gray; padding: .3rem .8rem .3rem 0; text-align: left; vertical-align: top; }
.scenes { display: flex; flex-wrap: wrap; gap: 1.5rem; list-style: none; padding: 0; }
.scenes li { width: 14rem; }
.scenes img { display: block; height: auto; max-width: 100%; }
.text { white-space: pre-line; }
'@ -replace '\r', ''

class KnownProblem : System.Exception {
    KnownProblem([string]$Message) : base($Message) { }
}

function Read-Bytes($Stream, $Left) {
    $memory = New-Object System.IO.MemoryStream
    $buffer = New-Object byte[] 81920
    try {
        while (($size = $Stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            $memory.Write($buffer, 0, $size)
            if ($memory.Length -gt $PartLimit) { throw [KnownProblem]::new("is larger than $($PartLimit / 1000000) MB") }
        }
    } finally {
        $Left.Bytes -= $memory.Length
    }
    , $memory.ToArray()
}

function ConvertTo-Text([byte[]]$Bytes) {
    $encoding = $Utf8
    if ($Bytes.Length -ge 2) {
        if (($Bytes[0] -eq 0xFF -and $Bytes[1] -eq 0xFE) -or ($Bytes[0] -eq 0x3C -and $Bytes[1] -eq 0)) { $encoding = [System.Text.Encoding]::Unicode }
        if (($Bytes[0] -eq 0xFE -and $Bytes[1] -eq 0xFF) -or ($Bytes[0] -eq 0 -and $Bytes[1] -eq 0x3C)) { $encoding = [System.Text.Encoding]::BigEndianUnicode }
    }
    $encoding.GetString($Bytes).TrimStart([char]0xFEFF)
}

function ConvertTo-Document([string]$Text) {
    $settings = New-Object System.Xml.XmlReaderSettings
    $settings.DtdProcessing = 'Prohibit'
    $settings.XmlResolver = $null
    $settings.CheckCharacters = $false
    $document = New-Object System.Xml.XmlDocument
    $document.XmlResolver = $null
    $document.Load([System.Xml.XmlReader]::Create((New-Object System.IO.StringReader($Text)), $settings))
    , $document
}

function Get-Nodes($Node, [string]$Name) { $Node.SelectNodes(".//*[local-name()='$Name']") }

function Get-OwnText($Node) {
    $pieces = foreach ($child in $Node.get_ChildNodes()) { if ($child.get_NodeType() -in 'Text', 'CDATA', 'Whitespace', 'SignificantWhitespace') { $child.get_Value() } }
    ($pieces -join '').Trim()
}

function Get-NodeText($Node, [string[]]$Names) {
    $found = $Node.SelectSingleNode((($Names | ForEach-Object { "*[local-name()='$_']" }) -join '/'))
    if ($found) { Get-OwnText $found } else { '' }
}

function Get-RootName($Part) {
    $stream = $Part.Open()
    try {
        $bytes = New-Object byte[] 4096
        $length = 0
        while (($size = $stream.Read($bytes, $length, $bytes.Length - $length)) -gt 0) { $length += $size }
    } finally {
        $stream.Dispose()
    }
    $start = New-Object byte[] $length
    [System.Array]::Copy($bytes, $start, $length)
    [regex]::Match((ConvertTo-Text $start), $RootPattern, 'Singleline').Groups['name'].Value
}

function Get-Picture($Scene) {
    $text = Get-NodeText $Scene 'Frame', 'Image'
    if (-not $text) { throw [KnownProblem]::new('the workbook holds no picture') }
    try { $bytes = [System.Convert]::FromBase64String($text) } catch { throw [KnownProblem]::new('the picture is damaged') }
    if ($bytes.Length -lt 33 -or [System.BitConverter]::ToString($bytes, 0, 8) -ne '89-50-4E-47-0D-0A-1A-0A') { throw [KnownProblem]::new('the picture is not a PNG file') }
    foreach ($start in 16, 20) {
        $side = [long]$bytes[$start] * 16777216 + [long]$bytes[$start + 1] * 65536 + [long]$bytes[$start + 2] * 256 + $bytes[$start + 3]
        if ($side -gt $PictureSideLimit) { throw [KnownProblem]::new("the picture has a side of more than $PictureSideLimit pixels") }
    }
    , $bytes
}

function Test-PictureEnd([byte[]]$Bytes) { [System.Text.Encoding]::GetEncoding('iso-8859-1').GetString($Bytes).Contains($PngEnd) }

function Get-TextBoxes($Layers) {
    foreach ($decorator in Get-Nodes $Layers 'Decorator') {
        if ((Get-NodeText $decorator 'IsVisible') -eq 'false') { continue }
        $lines = (Get-NodeText $decorator 'Label', 'Title', 'Text'), (Get-NodeText $decorator 'Label', 'Description', 'Text')
        $box = ($lines | Where-Object { $_ }) -join "`n"
        if ($box) { $box -replace '\r\n?', "`n" }
    }
}

function Get-Seconds($Scene) {
    $ticks = [long]0
    if ([long]::TryParse((Get-NodeText $Scene 'Duration'), [ref]$ticks)) { ($ticks / $TicksPerSecond).ToString([cultureinfo]::InvariantCulture) } else { '' }
}

function Read-Scene($Scene, [int]$TourNumber, [int]$SceneNumber, $Problems) {
    $place = "tour $TourNumber, scene $SceneNumber"
    $result = [pscustomobject]@{ Name = $Scene.GetAttribute('Name').Trim(); Texts = ''; Seconds = Get-Seconds $Scene; Picture = ''; Bytes = $null; UsesData = '' }
    try {
        $result.Bytes = Get-Picture $Scene
        $result.Picture = "tour$TourNumber-scene$SceneNumber.png"
        if (-not (Test-PictureEnd $result.Bytes)) { $Problems.Add("${place}: the end of the picture is absent") }
    } catch [KnownProblem] {
        $Problems.Add("${place}: $($_.Exception.Message)")
    }
    $content = Get-NodeText $Scene 'LayersContent'
    if ($content) {
        try {
            $layers = ConvertTo-Document $content
            $result.Texts = @(Get-TextBoxes $layers) -join "`n`n"
            $result.UsesData = if ($layers.SelectSingleNode('//*[@ModelQueryName!=""]')) { 'yes' } else { 'no' }
        } catch {
            $Problems.Add("${place}: the texts are damaged")
        }
    }
    $result
}

function Read-Tour($Document, [int]$TourNumber, $Problems) {
    $tour = $Document.get_DocumentElement()
    $description = $tour.GetAttribute('Description').Trim()
    $scenes = New-Object System.Collections.Generic.List[object]
    foreach ($scene in Get-Nodes $Document 'Scene') {
        if ($scenes.Count -ge $SceneLimit) {
            $Problems.Add("tour ${TourNumber}: the scenes after scene $SceneLimit")
            break
        }
        $scenes.Add((Read-Scene $scene $TourNumber ($scenes.Count + 1) $Problems))
    }
    [pscustomobject]@{
        Name = $tour.GetAttribute('Name').Trim()
        Description = if ($description -match $SampleDescriptions) { '' } else { $description }
        Scenes = $scenes
    }
}

function Test-Degrees([string]$Text, [double]$Limit) {
    $degrees = [double]0
    [double]::TryParse($Text, 'Float', [cultureinfo]::InvariantCulture, [ref]$degrees) -and [Math]::Abs($degrees) -le $Limit
}

function Read-Places($Document, $Left, $Problems) {
    $packed = Get-NodeText $Document.get_DocumentElement() 'cg'
    if (-not $packed) { return }
    $bytes = [System.Convert]::FromBase64String($packed)
    $headerLength = 10
    if ($bytes.Length -le $headerLength -or [System.BitConverter]::ToString($bytes, 0, 4) -ne '1F-8B-08-00') { throw [KnownProblem]::new('is damaged') }
    $memory = New-Object System.IO.MemoryStream($bytes, $headerLength, ($bytes.Length - $headerLength))
    $stream = New-Object System.IO.Compression.DeflateStream($memory, [System.IO.Compression.CompressionMode]::Decompress)
    $content = Read-Bytes $stream $Left
    if ($Left.Bytes -lt 0) { throw [KnownProblem]::new($TooMuchData) }
    foreach ($answer in Get-Nodes (ConvertTo-Document (ConvertTo-Text $content)) 'GeoResolution') {
        if ($Left.Places -le 0) {
            $problem = "the saved places after place $PlaceLimit"
            if (-not $Problems.Contains($problem)) { $Problems.Add($problem) }
            break
        }
        $Left.Places--
        $latitude = $answer.GetAttribute('lt').Trim()
        $longitude = $answer.GetAttribute('ln').Trim()
        if (-not (Test-Degrees $latitude 90) -or -not (Test-Degrees $longitude 180)) { continue }
        $address = @($answer.SelectNodes("(*[local-name()='AddressFields']/*)[position() <= 6]") | ForEach-Object { Get-OwnText $_ }) + @('') * 6
        [pscustomobject]@{
            Name = Get-NodeText $answer 'FormattedAddress'
            City = $address[1]
            County = $address[2]
            State = $address[3]
            'Postal code' = $address[4]
            Country = $address[5]
            Kind = $answer.GetAttribute('et')
            Latitude = $latitude
            Longitude = $longitude
        }
    }
}

function Read-Workbook([string]$Path, [string]$KnownProblems) {
    $result = [pscustomobject]@{
        Tours = New-Object System.Collections.Generic.List[object]
        Places = New-Object System.Collections.Generic.List[object]
        Problems = New-Object System.Collections.Generic.List[string]
    }
    $left = @{ Bytes = $WorkbookLimit; Places = $PlaceLimit }
    $stream = New-Object System.IO.FileStream($Path, 'Open', 'Read', 'ReadWrite, Delete')
    try {
        $zip = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Read)
        foreach ($part in $zip.Entries | Where-Object { $_.FullName -match $PartPattern } | Sort-Object { $_.FullName.Length }, FullName) {
            if ($KnownProblems.Contains("$($part.FullName) ")) { continue }
            $rootName = ''
            try {
                $rootName = Get-RootName $part
                if (-not $rootName) { continue }
                if ($left.Bytes -le 0) { throw [KnownProblem]::new($TooMuchData) }
                $partStream = $part.Open()
                try { $bytes = Read-Bytes $partStream $left } finally { $partStream.Dispose() }
                $document = ConvertTo-Document (ConvertTo-Text $bytes)
                if ($rootName -ceq 'Tour' -and $document.get_DocumentElement().get_NamespaceURI() -like $TourNamespaces) {
                    $result.Tours.Add((Read-Tour $document ($result.Tours.Count + 1) $result.Problems))
                }
                if ($rootName -ceq 'VisualizationLState') {
                    foreach ($place in Read-Places $document $left $result.Problems) { $result.Places.Add($place) }
                }
            } catch {
                $cause = $_.Exception.GetBaseException()
                if ($cause -is [System.UnauthorizedAccessException] -or ($cause -is [System.IO.IOException] -and $cause -isnot [System.IO.EndOfStreamException])) { throw }
                $kind = if ($rootName -ceq 'VisualizationLState') { 'the saved places: ' } else { '' }
                $result.Problems.Add("$kind$($part.FullName) $(if ($cause -is [KnownProblem]) { $cause.Message } else { 'is damaged' })")
            }
        }
    } finally {
        $stream.Dispose()
    }
    $result
}

function ConvertTo-Cell([string]$Text) {
    $pieces = foreach ($piece in [regex]::Split($Text, '([;\t\r\n])')) { if ($piece -match $FormulaStart) { "'$piece" } else { $piece } }
    '"' + ($pieces -join '').Replace('"', '""') + '"'
}

function ConvertTo-CsvText([string[]]$Columns, $Rows) {
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add(($Columns | ForEach-Object { ConvertTo-Cell $_ }) -join ',')
    foreach ($row in $Rows) { $lines.Add(($Columns | ForEach-Object { if ($_ -in $NumberColumns) { "$($row.$_)" } else { ConvertTo-Cell $row.$_ } }) -join ',') }
    $ByteOrderMark + ($lines -join "`r`n") + "`r`n"
}

function Get-SceneRows($Tours) {
    $tourNumber = 0
    foreach ($tour in $Tours) {
        $tourNumber++
        $row = [ordered]@{ 'Tour number' = $tourNumber; Tour = $tour.Name; 'Tour description' = $tour.Description; Scene = ''; 'Scene name' = ''; Texts = ''; Seconds = ''; Picture = ''; 'Uses data' = '' }
        if (-not $tour.Scenes.Count) { [pscustomobject]$row }
        $sceneNumber = 0
        foreach ($scene in $tour.Scenes) {
            $sceneNumber++
            $row['Scene'] = $sceneNumber
            $row['Scene name'] = $scene.Name
            $row['Texts'] = $scene.Texts
            $row['Seconds'] = $scene.Seconds
            $row['Picture'] = $scene.Picture
            $row['Uses data'] = $scene.UsesData
            [pscustomobject]$row
        }
    }
}

function Get-FirstRows($Rows, $Problems) {
    $left = $SceneLettersLimit
    $count = 0
    foreach ($row in $Rows) {
        foreach ($column in $SceneColumns) { $left -= "$($row.$column)".Length }
        if ($left -lt 0) {
            $Problems.Add("scenes.csv: the rows after row $count, because the file holds too much data")
            break
        }
        $count++
        $row
    }
}

function Get-DistinctPlaces($Places) {
    $known = New-Object System.Collections.Generic.HashSet[string]
    $Places | Where-Object { $place = $_; $known.Add(($PlaceColumns | ForEach-Object { $place.$_ }) -join "`t") } | Sort-Object Country, State, County, Name
}

function ConvertTo-Markup([string]$Text) { [System.Net.WebUtility]::HtmlEncode($Text) }

function ConvertTo-ShortMarkup([string]$Text, [int]$Limit) {
    if ($Text.Length -le $Limit) { return "<bdi>$(ConvertTo-Markup $Text)</bdi>" }
    "<bdi>$(ConvertTo-Markup $Text.Substring(0, $Limit))</bdi> (scenes.csv can have the full text)"
}

function Get-TourMarkup($Tour, [int]$TourNumber, [string]$Address) {
    $name = if ($Tour.Name) { $Tour.Name } else { 'a tour with no name' }
    "<h3>Tour ${TourNumber}: $(ConvertTo-ShortMarkup $name $ShownNameLimit)</h3>"
    if ($Tour.Description) { "<p class=""text"">$(ConvertTo-ShortMarkup $Tour.Description $ShownTextLimit)</p>" }
    if (-not $Tour.Scenes.Count) { '<p>This tour has no scene.</p>' }
    '<ol class="scenes">'
    $sceneNumber = 0
    foreach ($scene in $Tour.Scenes) {
        $sceneNumber++
        $picture = "$Address/$($scene.Picture)"
        '<li>'
        if ($scene.Picture) { "<a href=""$picture""><img src=""$picture"" alt=""The picture of scene $sceneNumber"" loading=""lazy""></a>" } else { '<p>No picture.</p>' }
        "<p>Scene $sceneNumber$(if ($scene.Name) { ": $(ConvertTo-ShortMarkup $scene.Name $ShownNameLimit)" })$(if ($scene.Seconds) { ", $($scene.Seconds) seconds" })</p>"
        if ($scene.Texts) { "<p class=""text"">$(ConvertTo-ShortMarkup $scene.Texts $ShownTextLimit)</p>" }
        if ($scene.UsesData -eq 'no') { '<p>The workbook names no data for this scene. The scene can be empty in Excel too.</p>' }
        '</li>'
    }
    '</ol>'
}

function Get-WorkbookMarkup($Tours, [string]$FolderName, [int]$PlaceCount) {
    $address = [uri]::EscapeDataString($FolderName)
    "<p><a href=""$address/scenes.csv"">scenes.csv</a> has the names, the texts, and the seconds of the scenes.</p>"
    if ($PlaceCount) { "<p><a href=""$address/places.csv"">places.csv</a> has the coordinates of $PlaceCount places that Excel saved.</p>" }
    $tourNumber = 0
    foreach ($tour in $Tours) {
        $tourNumber++
        Get-TourMarkup $tour $tourNumber $address
    }
}

function Get-Page($Saved, $NotSaved, [int]$Pictures, [string]$Summary) {
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $styleHash = [System.Convert]::ToBase64String($algorithm.ComputeHash($Utf8.GetBytes($Style)))
    $algorithm.Dispose()
    '<!DOCTYPE html>'
    '<html lang="en">'
    '<head>'
    '<meta charset="utf-8">'
    "<meta http-equiv=""Content-Security-Policy"" content=""default-src 'none'; style-src 'sha256-$styleHash'; img-src 'self' file:; base-uri 'none'; form-action 'none'"">"
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
    '<title>Saved 3D Maps tours</title>'
    "<style>$Style</style>"
    '</head>'
    '<body>'
    '<h1>Saved 3D Maps tours</h1>'
    "<p>Workbooks: $Summary.</p>"
    "<p>This page shows $($Saved.Count) workbooks and $Pictures pictures. Files and folders with something missing: $($NotSaved.Count).</p>"
    if ($NotSaved.Count) {
        '<h2>What is missing</h2>'
        "<p>The same list is in <a href=""$NotSavedName"">$NotSavedName</a>.</p>"
        '<table><thead><tr><th>File or folder</th><th>What the script did not save, or the reason</th></tr></thead><tbody>'
        foreach ($row in $NotSaved) { "<tr><td><bdi>$(ConvertTo-Markup $row.File)</bdi></td><td>$(ConvertTo-Markup $row.Reason)</td></tr>" }
        '</tbody></table>'
    }
    '<h2>All workbooks</h2>'
    if ($Saved.Count) {
        '<table><thead><tr><th>Workbook</th><th>Tours</th><th>Pictures</th><th>Last change (UTC)</th></tr></thead><tbody>'
        foreach ($entry in $Saved) {
            "<tr><td><a href=""#$($entry.Anchor)""><bdi>$(ConvertTo-Markup $entry.Path)</bdi></a></td><td>$($entry.Tours)</td><td>$($entry.Pictures)</td><td>$($entry.Day)</td></tr>"
        }
        '</tbody></table>'
    } else {
        '<p>The script saved no tour.</p>'
    }
    foreach ($entry in $Saved) {
        "<section id=""$($entry.Anchor)"">"
        "<h2><bdi>$(ConvertTo-Markup $entry.Path)</bdi></h2>"
        $entry.Markup
        '</section>'
    }
    '<footer><p>Save-Tours.ps1 of Tour viewer made this page. AI agents wrote the script, and no person read each line. Tour viewer is not affiliated with Microsoft. Excel is a trademark of Microsoft.</p></footer>'
    '</body>'
    '</html>'
}

function Save-File([string]$Path, [byte[]]$Bytes) {
    $stream = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::CreateNew)
    try { $stream.Write($Bytes, 0, $Bytes.Length) } finally { $stream.Dispose() }
}

function Get-FolderName([string]$RelativePath, [int]$Number) {
    $name = [System.IO.Path]::GetFileNameWithoutExtension($RelativePath) -replace '[^\p{L}\p{M}\p{N} _-]', '_'
    $name = $name.Substring(0, [Math]::Min($name.Length, $FolderNameLimit)).Trim(' ', '_', '-')
    "$(if ($name) { $name } else { 'workbook' })-$Number"
}

function Get-RelativePath([string]$Path) {
    if ($Path.Length -gt $root.Length -and $Path.StartsWith($root, 'OrdinalIgnoreCase')) { $Path.Substring($root.Length) } else { '.' }
}

function Get-Reason([string]$Problem, [string]$Path) {
    $reason = ($Problem -replace '^not read: ', '').Replace($Path, (Get-RelativePath $Path)).Replace($output, '.')
    if ($root.Length -gt 1) { $reason = $reason.Replace($root, '').Replace($root.Substring(0, $root.Length - 1), '.') }
    $reason
}

function Get-ListedWorkbooks {
    $known = New-Object System.Collections.Generic.HashSet[string]
    foreach ($row in Import-Csv -LiteralPath $List -Encoding UTF8) {
        foreach ($column in 'Path', 'Tours', 'Problem') {
            if ($row.PSObject.Properties.Name -notcontains $column) { throw "The list is not a result of Find-Tours.ps1, because it has no column ""$column"": $List" }
        }
        if ($row.Tours -notmatch '^\d{0,9}$') { throw "The list is not a result of Find-Tours.ps1, because this is not a count of tours: $($row.Tours)" }
        if (-not "$($row.Path)$separator".StartsWith($root, 'OrdinalIgnoreCase') -or $row.Path -match '(^|[\\/])\.\.([\\/]|$)') { throw "The list names a path that is not in the folder $($root): $($row.Path)" }
        if ($known.Add($row.Path)) { $row }
    }
}

function Write-Workbook($Workbook, [string]$RelativePath, [string]$Path, $Problems) {
    $script:folderNumber++
    $folderName = Get-FolderName $RelativePath $folderNumber
    $directory = [System.IO.Path]::Combine($output, $folderName)
    [void](New-Item -ItemType Directory -Path $directory)
    $pictures = @($Workbook.Tours | ForEach-Object { $_.Scenes } | Where-Object { $_.Picture })
    foreach ($scene in $pictures) { Save-File ([System.IO.Path]::Combine($directory, $scene.Picture)) $scene.Bytes }
    Save-File ([System.IO.Path]::Combine($directory, 'scenes.csv')) $Utf8.GetBytes((ConvertTo-CsvText $SceneColumns (Get-FirstRows (Get-SceneRows $Workbook.Tours) $Problems)))
    $places = @(Get-DistinctPlaces $Workbook.Places)
    if ($places.Count) { Save-File ([System.IO.Path]::Combine($directory, 'places.csv')) $Utf8.GetBytes((ConvertTo-CsvText $PlaceColumns $places)) }
    [pscustomobject]@{
        Path = $RelativePath
        Anchor = "w$folderNumber"
        Day = [System.IO.File]::GetLastWriteTimeUtc($Path).ToString('yyyy-MM-dd', [cultureinfo]::InvariantCulture)
        Tours = $Workbook.Tours.Count
        Pictures = $pictures.Count
        Markup = @(Get-WorkbookMarkup $Workbook.Tours $folderName $places.Count) -join "`n"
    }
}

function Save-Row($Row) {
    $relativePath = Get-RelativePath $Row.Path
    $reasons = New-Object System.Collections.Generic.List[string]
    if ($Row.Problem) { $reasons.Add((Get-Reason $Row.Problem $Row.Path)) }
    $tours = [int]"0$($Row.Tours)"
    $entry = $null
    if ($tours) {
        try {
            $workbook = Read-Workbook $Row.Path $Row.Problem
            foreach ($problem in $workbook.Problems) { $reasons.Add($problem) }
            $namedParts = @($workbook.Problems | Where-Object { $_ -match $NamedPart }).Count
            if ($tours - $workbook.Tours.Count -gt $namedParts) { $reasons.Add("Find-Tours.ps1 counted $tours tours, and this script found $($workbook.Tours.Count)") }
            if ($workbook.Tours.Count) {
                $entry = Write-Workbook $workbook $relativePath $Row.Path $reasons
                $saved.Add($entry)
            }
        } catch {
            $reasons.Add((Get-Reason $_.Exception.GetBaseException().Message $Row.Path))
        }
    }
    if (-not [System.IO.Directory]::Exists($Row.Path)) { $outcomes[$relativePath] = if ($entry) { 'Saved' } elseif ($reasons.Count) { 'NotSaved' } else { 'NoTour' } }
    if ($reasons.Count) { $notSaved.Add([pscustomobject]@{ File = $relativePath; Reason = $reasons -join '; ' }) }
    Write-Progress -Activity 'Save the tours' -Status "Workbooks saved: $($saved.Count). With something missing: $($notSaved.Count)."
}

$separator = [string][System.IO.Path]::DirectorySeparatorChar
$finder = Join-Path $PSScriptRoot 'Find-Tours.ps1'
if (-not (Test-Path -LiteralPath $finder -PathType Leaf)) { throw 'Put Find-Tours.ps1 into the folder of this script. Save-Tours.ps1 uses it for the search.' }
if (-not (Test-Path -LiteralPath $Folder -PathType Container)) { throw "This is not a folder: $Folder" }
$root = (Get-Item -LiteralPath $Folder -Force).FullName.TrimEnd('\', '/') + $separator
$output = [System.IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFolder))
if ($output -ne [System.IO.Path]::GetPathRoot($output)) { $output = $output.TrimEnd('\', '/') }
if (Get-Item -LiteralPath $output -Force -ErrorAction SilentlyContinue) { throw "Something with the name of the output folder exists. Nothing is written. Each run makes a new folder, so give a new name: $output" }

$saved = New-Object System.Collections.Generic.List[object]
$notSaved = New-Object System.Collections.Generic.List[object]
$outcomes = New-Object System.Collections.Hashtable
$folderNumber = 0
Write-Progress -Activity 'Save the tours' -Status 'Search'
if ($List) {
    $rows = @(Get-ListedWorkbooks | Sort-Object Path)
} else {
    Get-ChildItem -LiteralPath $root -Recurse -File -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -in $WorkbookExtensions -and -not $_.Name.StartsWith($LockFilePrefix) } |
        ForEach-Object { $outcomes[(Get-RelativePath $_.FullName)] = 'NoTour' }
    $rows = @(& $finder $root | Sort-Object Path)
}
[void](New-Item -ItemType Directory -Path $output)
foreach ($row in $rows) { Save-Row $row }
Write-Progress -Activity 'Save the tours' -Completed

$missing = @($notSaved | Sort-Object File)
$pictures = 0
foreach ($entry in $saved) { $pictures += $entry.Pictures }
$counts = @{ Saved = 0; NoTour = 0; NotSaved = 0 }
foreach ($outcome in $outcomes.Values) { $counts[$outcome]++ }
$summary = "$($outcomes.Count) read: $($counts.Saved) saved, $($counts.NoTour) with no tour, $($counts.NotSaved) not saved"
$notSavedPath = [System.IO.Path]::Combine($output, $NotSavedName)
$pagePath = [System.IO.Path]::Combine($output, $PageName)
Save-File $notSavedPath $Utf8.GetBytes((ConvertTo-CsvText @('File', 'Reason') $missing))
Save-File $pagePath $Utf8.GetBytes(((Get-Page $saved $missing $pictures $summary) -join "`n"))

[pscustomobject]@{
    Pictures = $pictures
    SomethingMissing = $missing.Count
    Page = $pagePath
    MissingList = $notSavedPath
    Workbooks = $summary
}
