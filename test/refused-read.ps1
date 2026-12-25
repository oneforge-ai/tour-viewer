param([string]$Folder = "$PSScriptRoot/..")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

$root = Join-Path ([System.IO.Path]::GetTempPath()) "refused-read-$PID"
$books = "$root/books"
$null = New-Item -ItemType Directory $books
$tour = '<Tour xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes><Scene/></Scenes><!--' + ('x' * 400000) + '--></Tour>'

$stream = [System.IO.File]::Create("$books/Sales.xlsx")
$zip = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
$writer = [System.IO.StreamWriter]::new($zip.CreateEntry('customXml/item1.xml', [System.IO.Compression.CompressionLevel]::NoCompression).Open())
$writer.Write($tour)
$writer.Dispose()
$zip.Dispose()
$stream.Dispose()

$findRead = '$size = ([System.IO.FileStream]$this).Read($Buffer, $Offset, $Count)'
$saveRead = '$memory.Write($buffer, 0, $size)'
$findText = [System.IO.File]::ReadAllText((Resolve-Path "$Folder/Find-Tours.ps1"))
$saveText = [System.IO.File]::ReadAllText((Resolve-Path "$Folder/Save-Tours.ps1"))
if (-not $findText.Contains($findRead) -or -not $saveText.Contains($saveRead)) { throw 'The scripts have no such line.' }

$failed = 0
function Test-Equal($Name, $Actual, $Expected) {
    if ($Actual -ceq $Expected) { Write-Output "PASS $Name" } else { $script:failed++; Write-Output "FAIL ${Name}: $Actual" }
}

function New-ScriptFolder($Name, $FindLine, $SaveLine) {
    $scripts = "$root/$Name"
    $null = New-Item -ItemType Directory $scripts
    [System.IO.File]::WriteAllText("$scripts/Find-Tours.ps1", $findText.Replace($findRead, "$FindLine`n        $findRead"))
    [System.IO.File]::WriteAllText("$scripts/Save-Tours.ps1", $saveText.Replace($saveRead, "$SaveLine`n        $saveRead"))
    $scripts
}

function Get-SavedReason($Scripts) {
    $null = & "$Scripts/Save-Tours.ps1" $books "$Scripts/result"
    (Import-Csv "$Scripts/result/not-saved.csv").Reason
}

$part = 'customXml/item1.xml'
$cases = @(
    @('a refused read', 'System.UnauthorizedAccessException', 'Access to the path is denied.', "$part gave a read error: Access to the path is denied.", 'Access to the path is denied.'),
    @('an error of the network', 'System.IO.IOException', 'The network name is no longer available.', "$part gave a read error: The network name is no longer available.", 'The network name is no longer available.'),
    @('an early end of the data', 'System.IO.EndOfStreamException', 'The data ends.', "$part is damaged", "$part is damaged"),
    @('data that is not correct', 'System.IO.InvalidDataException', 'The data is wrong.', "$part is damaged", "$part is damaged")
)
$number = 0
foreach ($case in $cases) {
    $number++
    $name, $type, $message, $foundReason, $savedReason = $case
    $throwLine = "throw [$type]::new('$message')"
    $findScripts = New-ScriptFolder "find-$number" "if (`$this.Position -gt 100000 -and `$this.Position -lt 200000) { $throwLine }" ''
    Test-Equal "Find-Tours.ps1 gives the reason for $name" (& "$findScripts/Find-Tours.ps1" $books).Problem "not read: $foundReason"
    $saveScripts = New-ScriptFolder "save-$number" '' $throwLine
    Test-Equal "Save-Tours.ps1 gives the reason for $name" (Get-SavedReason $saveScripts) $savedReason
}

$good = New-ScriptFolder 'good' '' ''
Test-Equal 'with no error, Find-Tours.ps1 gives no reason' "$((& "$good/Find-Tours.ps1" $books).Problem)" ''
Test-Equal 'with no error, Save-Tours.ps1 names only the absent picture' (Get-SavedReason $good) 'tour 1, scene 1: the workbook holds no picture'

Remove-Item -Recurse $root
exit $failed
