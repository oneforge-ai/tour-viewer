[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Folder
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Write-Verbose 'AI agents wrote the code and the tests, and no person read each line. MIT licence, The tour-viewer authors, https://github.com/oneforge-ai/tour-viewer/blob/main/LICENSE'

$WorkbookExtensions = '.xlsx', '.xlsm', '.xlsb'
$LockFilePrefix = '~$'
$TourPartName = '^customXml/item[0-9]+\.xml$'
$TourNamespaces = 'http://microsoft.data.visualization.engine.tours/*'
$PartLimit = 300000000

function New-Result($File, $Tours, $Scenes, $Problem) {
    [pscustomobject]@{
        Path = $File.FullName
        Tours = $Tours
        Scenes = $Scenes
        LastWriteTime = $File.LastWriteTime
        Problem = $Problem
    }
}

function Test-CloudOnly([long]$Attributes) {
    $offline = 0x1000
    $recallOnOpen = 0x40000
    $recallOnDataAccess = 0x400000
    ($Attributes -band ($offline -bor $recallOnOpen -bor $recallOnDataAccess)) -ne 0
}

function Get-FormatProblem($Stream) {
    $bytes = New-Object byte[] 8
    [void]$Stream.Read($bytes, 0, $bytes.Length)
    [void]$Stream.Seek(0, 'Begin')
    $signature = [System.BitConverter]::ToString($bytes)
    if ($signature -eq 'D0-CF-11-E0-A1-B1-1A-E1') { return 'the file has a password, or it is an old .xls file' }
    if ($signature -notlike '50-4B-*') { return 'the file is not a ZIP file, so it is not a workbook' }
}

function Get-PartEncoding($Part) {
    $stream = $Part.Open()
    try {
        $first = $stream.ReadByte()
        $second = $stream.ReadByte()
    } finally {
        $stream.Dispose()
    }
    if (($first -eq 0xFF -and $second -eq 0xFE) -or ($first -eq 0x3C -and $second -eq 0)) { return [System.Text.Encoding]::Unicode }
    if (($first -eq 0xFE -and $second -eq 0xFF) -or ($first -eq 0 -and $second -eq 0x3C)) { return [System.Text.Encoding]::BigEndianUnicode }
    [System.Text.Encoding]::UTF8
}

function Get-SceneCountOfTour($Part) {
    $encoding = Get-PartEncoding $Part
    $settings = New-Object System.Xml.XmlReaderSettings
    $settings.DtdProcessing = 'Prohibit'
    $settings.XmlResolver = $null
    $settings.CheckCharacters = $false
    $settings.MaxCharactersInDocument = [long]($PartLimit / $encoding.GetByteCount('<'))
    $text = New-Object System.IO.StreamReader($Part.Open(), $encoding)
    try {
        $xml = [System.Xml.XmlReader]::Create($text, $settings)
        [void]$xml.MoveToContent()
        if ($xml.LocalName -cne 'Tour' -or $xml.NamespaceURI -notlike $TourNamespaces) { return }
        $namespace = $xml.NamespaceURI
        $scenes = 0
        while ($xml.ReadToFollowing('Scene', $namespace)) { $scenes++ }
        $scenes
    } finally {
        $text.Dispose()
    }
}

function Read-Tours($File, $Stream) {
    $tours = 0
    $scenes = 0
    $problems = @()
    $zip = New-Object System.IO.Compression.ZipArchive($Stream, [System.IO.Compression.ZipArchiveMode]::Read)
    try {
        foreach ($part in $zip.Entries) {
            if ($part.FullName -notmatch $TourPartName) { continue }
            if ($part.Length -gt $PartLimit) {
                $problems += "$($part.FullName) is larger than 300 MB"
                continue
            }
            try {
                $scenesOfTour = Get-SceneCountOfTour $part
            } catch {
                $problems += "$($part.FullName) is damaged"
                continue
            }
            if ($null -ne $scenesOfTour) {
                $tours++
                $scenes += $scenesOfTour
            }
        }
    } finally {
        $zip.Dispose()
    }
    if ($problems) { return New-Result $File $tours $scenes "not read: $($problems -join '; ')" }
    if ($tours) { New-Result $File $tours $scenes $null }
}

function Read-Workbook($File) {
    if (Test-CloudOnly $File.Attributes) { return New-Result $File $null $null 'not read: the file is only in the cloud' }
    try {
        $stream = [System.IO.File]::Open($File.FullName, 'Open', 'Read', 'ReadWrite, Delete')
    } catch {
        return New-Result $File $null $null "not read: $($_.Exception.GetBaseException().Message)"
    }
    try {
        $formatProblem = Get-FormatProblem $stream
        if ($formatProblem) { return New-Result $File $null $null "not read: $formatProblem" }
        Read-Tours $File $stream
    } catch [System.IO.InvalidDataException] {
        New-Result $File $null $null 'not read: the ZIP file is damaged'
    } catch {
        New-Result $File $null $null "not read: $($_.Exception.GetBaseException().Message)"
    } finally {
        $stream.Dispose()
    }
}

if (-not (Test-Path -LiteralPath $Folder -PathType Container)) { throw "This is not a folder: $Folder" }

Get-ChildItem -LiteralPath $Folder -Recurse -File -Force -ErrorAction SilentlyContinue -ErrorVariable folderErrors |
    Where-Object { $_.Extension -in $WorkbookExtensions -and -not $_.Name.StartsWith($LockFilePrefix) } |
    ForEach-Object { Read-Workbook $_ }

foreach ($folderError in $folderErrors) {
    [pscustomobject]@{
        Path = [string]$folderError.TargetObject
        Tours = $null
        Scenes = $null
        LastWriteTime = $null
        Problem = "not read: $($folderError.Exception.Message)"
    }
}
