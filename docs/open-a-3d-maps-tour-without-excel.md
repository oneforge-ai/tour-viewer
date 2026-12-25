# How to open an Excel 3D Maps tour without Excel

Excel shows: "This workbook has 3D Maps tours available. Open 3D Maps to edit or play the tours." But 3D Maps is off, or you have no Excel for Windows. The tour is still in the file. An .xlsx or .xlsm file is a ZIP file. It holds the texts of each scene and one small picture of it.

| What you want | Use | What you need |
|---|---|---|
| The tour as a video, with its movement | [Way 1](#way-1-a-video-from-excel) | Excel for Windows, before Microsoft retires 3D Maps |
| The pictures of the scenes, with no other program | [Way 2](#way-2-the-pictures-with-powershell) | PowerShell |
| The pictures, the texts, the data columns, and simple maps on one page | [Way 3](#way-3-all-scenes-on-one-page-with-tour-viewer) | A current browser |

First make a copy of the workbook. Use only the copy.

## Way 1: a video from Excel

Only Excel can play the tour, so a video is the best copy. We did not test this way, because it needs Windows and Excel.

1. If Excel says "This command is currently disabled", read the page of Microsoft: [3D Maps is disabled by default in Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-disabled-by-default-in-excel-for-windows). It tells how to turn 3D Maps on again, and which protection you lose. At work, ask your IT administrator first.
2. Export the tour, as this page of Microsoft tells: [3D Maps is being retired from Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-being-retired-from-excel-for-windows).
3. Turn 3D Maps off again.

For Excel in Microsoft 365, Microsoft plans to start the retirement in the middle of March 2027. After that, this way does not work there. In Excel 2024, 2021, and 2019, 3D Maps will also stop working, but the pages of Microsoft give no date for it.

## Way 2: the pictures with PowerShell

This script reads the workbook, and it changes nothing in it. It writes one PNG file for each scene.

1. Make a new folder. Put the copy of the workbook into it. Windows can hide the end of a file name, such as `.xlsx`. To see it, select "View", "Show", and "File name extensions" in the File Explorer. These words are from [a page of Microsoft](https://support.microsoft.com/en-us/windows/common-file-name-extensions-in-windows-da4a4430-8e76-89c5-59f7-1cdbbc75cb01). Nobody tested them on Windows. Then give the copy the name `my-workbook.xlsx`, also if it was an .xlsm or .xlsb file. If the script cannot find the file, look for a name with two ends, such as `my-workbook.xlsx.xlsm`. Remove the second end.
2. Open PowerShell in this folder: in the File Explorer, open the folder, type `powershell` into the address bar, and press Enter. We did not test this step on Windows.
3. Paste this text, and press Enter:

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem
$file = $zip = $scenes = $null
$file = Get-Item '.\my-workbook.xlsx'
$zip = [IO.Compression.ZipFile]::OpenRead($file.FullName)
$scenes = foreach ($part in $zip.get_Entries()) {
    if ($part.FullName -notmatch '^customXml/item(\d+)\.xml$') { continue }
    $id = $Matches[1]
    $xml = New-Object Xml.XmlDocument
    $xml.XmlResolver = $null
    $stream = $part.Open()
    $xml.Load($stream)
    $stream.Close()
    if ($xml.DocumentElement.LocalName -ne 'Tour') { continue }
    $number = 0
    foreach ($scene in $xml.DocumentElement.Scenes.Scene) {
        $number++
        $picture = "tour$id-scene$number.png"
        $path = Join-Path $file.DirectoryName $picture
        if ($scene.Frame.Image) {
            [IO.File]::WriteAllBytes($path, [Convert]::FromBase64String($scene.Frame.Image))
        } else { $picture = 'no picture' }
        [pscustomobject]@{
            Tour    = $xml.DocumentElement.GetAttribute('Name')
            Scene   = $number
            Name    = $scene.GetAttribute('Name')
            Seconds = [long]$scene.Duration / 10000000
            Picture = $picture
        }
    }
}
$zip.Dispose()
$scenes | Format-Table -AutoSize -Wrap -GroupBy Tour -Property Picture, Scene, Seconds, Name
```

For the example workbook of Tour viewer, it prints this table:

```text
   Tour: Ten large cities of the world

Picture          Scene Seconds Name
-------          ----- ------- ----
tour1-scene1.png     1       8 
tour1-scene2.png     2       6 
tour1-scene3.png     3       6 
tour1-scene4.png     4       6 
```

The column "Picture" has the name of each file. If it prints nothing, and no error, the workbook holds no tour. After an error, the workbook can still hold a tour, so keep the file. The script can also print nothing for a damaged file that holds a tour. So keep the file also when it prints nothing. The column "Name" is empty when the author gave the scene no name.

We ran the script with PowerShell 7.5 on Linux, on 32 public workbooks. 29 of them have a tour, and the script wrote each of their 56 pictures. We did not test it on Windows. It does not read .xls files, or a file with a password.

The script can also read an .xlsb file. We tested this only with a small file that we made, and not with a file from Excel.

## Way 3: all scenes on one page with Tour viewer

We make Tour viewer. It is free, it is one HTML page, and your file stays on your computer.

1. On [github.com/oneforge-ai/tour-viewer](https://github.com/oneforge-ai/tour-viewer), click "Code", and then click "Download ZIP". Unpack the ZIP file into one folder.
2. Open `index.html` from this folder in a current version of Chrome, Edge, Firefox, or Safari.
3. Select your .xlsx or .xlsm file, or drop it on the page.
4. Click "Save these tours as one HTML file". You can open this file later with no network and with no Tour viewer.
5. If the page shows the button "Save the places and their coordinates (CSV)", click it too. The HTML file does not hold these places. It can have a map of them, with no names and no exact coordinates.
6. To keep one picture as a PNG file, click the button "Save the picture of scene 1", or the button of a different scene.

We tested steps 2 to 6 in Chromium and Firefox on Linux. Nobody tested the page on Windows. In our test, 13 of 29 workbooks with a tour had saved places.

## What you do not get with way 2 and way 3

- The movement, the heights, and the colors on the map. The small picture can show a part of them.
- A large picture. Each saved picture is 212 × 117 pixels in the 29 workbooks that we tested.
- A tour that somebody exported as a video, and did not save in the workbook.

## Which of your workbooks hold a tour?

`Find-Tours.ps1` in the same ZIP file looks in a folder and in all its subfolders, and it lists the workbooks with a tour. It cannot see a tour in some files, for example a file with a password. It lists such a file with the reason. [How to use it](find-tours.md) gives the steps. We did not test it on Windows.

We last looked at this page on December 25, 2026. We are not affiliated with Microsoft. Excel is a trademark of Microsoft. AI agents wrote this page.
