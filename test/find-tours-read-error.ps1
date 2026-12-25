param([string]$Script = "$PSScriptRoot/../Find-Tours.ps1")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

$root = Join-Path ([System.IO.Path]::GetTempPath()) "read-error-$PID"
$null = New-Item -ItemType Directory $root
$tour = '<Tour xmlns="http://microsoft.data.visualization.engine.tours/1.0"><Scenes><Scene/></Scenes><!--' + ('x' * 400000) + '--></Tour>'

$stream = [System.IO.File]::Create("$root/Sales.xlsx")
$zip = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
$writer = [System.IO.StreamWriter]::new($zip.CreateEntry('customXml/item1.xml', [System.IO.Compression.CompressionLevel]::NoCompression).Open())
$writer.Write($tour)
$writer.Dispose()
$zip.Dispose()
$stream.Dispose()

$readLine = '$size = ([System.IO.FileStream]$this).Read($Buffer, $Offset, $Count)'
$errorLine = "if (`$this.Position -gt 100000 -and `$this.Position -lt 200000) { throw [System.IO.IOException]::new('The network name is no longer available.') }"
$text = [System.IO.File]::ReadAllText((Resolve-Path $Script))
if (-not $text.Contains($readLine)) { throw 'The script has no such line.' }
$failing = "$root/Find-Tours-with-error.ps1"
[System.IO.File]::WriteAllText($failing, $text.Replace($readLine, "$errorLine`n        $readLine"))

$failed = 0
function Test-Equal($Name, $Actual, $Expected) {
    if ($Actual -ceq $Expected) { Write-Output "PASS $Name" } else { $script:failed++; Write-Output "FAIL ${Name}: $Actual" }
}

$good = & $Script $root
Test-Equal 'the workbook has one tour and no problem' "$($good.Tours)|$($good.Scenes)|$($good.Problem)" '1|1|'
$bad = & $failing $root
Test-Equal 'a read error is not reported as a damaged part' $bad.Problem 'not read: customXml/item1.xml gave a read error: The network name is no longer available.'

Remove-Item -Recurse $root
exit $failed
