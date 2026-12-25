# So öffnen Sie eine Excel-Tour aus 3D Maps ohne Excel

In Ihrer Arbeitsmappe steht ein Hinweis von Excel: Die Mappe enthält Touren aus 3D Maps, und zum Bearbeiten oder Abspielen sollen Sie 3D Maps öffnen. Aber 3D Maps (3D-Karte) ist ausgeschaltet, oder Sie haben kein Excel für Windows. Die Tour ist trotzdem noch in der Datei. Eine .xlsx- oder .xlsm-Datei ist eine ZIP-Datei. Sie enthält die Texte jeder Szene und ein kleines Bild davon.

| Was Sie möchten | Weg | Was Sie brauchen |
|---|---|---|
| Die Tour als Video, mit ihrer Bewegung | [Weg 1](#weg-1-ein-video-aus-excel) | Excel für Windows, bevor Microsoft 3D Maps einstellt |
| Die Bilder der Szenen, ohne weiteres Programm | [Weg 2](#weg-2-die-bilder-mit-powershell) | PowerShell |
| Die Bilder, die Texte, die Datenspalten und einfache Karten auf einer Seite | [Weg 3](#weg-3-alle-szenen-auf-einer-seite-mit-tour-viewer) | Einen aktuellen Browser |

Machen Sie zuerst eine Kopie der Arbeitsmappe. Arbeiten Sie nur mit der Kopie.

## Weg 1: ein Video aus Excel

Nur Excel kann die Tour abspielen. Deshalb ist ein Video die beste Kopie. Diesen Weg haben wir nicht getestet, denn er braucht Windows und Excel.

1. Wenn Excel „This command is currently disabled“ meldet (sinngemäß: Dieser Befehl ist zurzeit deaktiviert), lesen Sie diese Seite von Microsoft (Link auf Englisch): [3D Maps is disabled by default in Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-disabled-by-default-in-excel-for-windows). Dort steht, wie Sie 3D Maps wieder einschalten und welchen Schutz Sie dabei verlieren. Fragen Sie am Arbeitsplatz zuerst Ihre IT-Administration.
2. Exportieren Sie die Tour so, wie es diese Seite von Microsoft beschreibt (Link auf Englisch): [3D Maps is being retired from Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-being-retired-from-excel-for-windows).
3. Schalten Sie 3D Maps wieder aus.

In Excel für Microsoft 365 will Microsoft Mitte März 2027 mit der Einstellung beginnen. Danach funktioniert dieser Weg dort nicht mehr. Auch in Excel 2024, 2021 und 2019 wird 3D Maps nicht mehr funktionieren, aber die Seiten von Microsoft nennen dafür kein Datum.

## Weg 2: die Bilder mit PowerShell

Dieses Skript liest die Arbeitsmappe und ändert nichts darin. Es schreibt für jede Szene eine PNG-Datei.

1. Legen Sie einen neuen Ordner an. Legen Sie die Kopie der Arbeitsmappe hinein. Windows kann die Endung eines Dateinamens ausblenden, zum Beispiel `.xlsx`. Um sie zu sehen, wählen Sie im Datei-Explorer „Ansicht“, „Anzeigen“ und „Dateinamenerweiterungen“. Diese Wörter stammen von [einer Seite von Microsoft](https://support.microsoft.com/de-de/windows/common-file-name-extensions-in-windows-da4a4430-8e76-89c5-59f7-1cdbbc75cb01). Unter Windows hat sie niemand getestet. Geben Sie dann der Kopie den Namen `my-workbook.xlsx`, auch wenn sie eine .xlsm- oder .xlsb-Datei war. Wenn das Skript die Datei nicht findet, suchen Sie nach einem Namen mit zwei Endungen, zum Beispiel `my-workbook.xlsx.xlsm`. Entfernen Sie die zweite Endung.
2. Öffnen Sie PowerShell in diesem Ordner: Öffnen Sie den Ordner im Datei-Explorer, geben Sie `powershell` in die Adressleiste ein, und drücken Sie die Eingabetaste. Diesen Schritt haben wir unter Windows nicht getestet.
3. Fügen Sie diesen Text ein, und drücken Sie die Eingabetaste:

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

Für die Beispielmappe von Tour viewer gibt das Skript diese Tabelle aus:

```text
   Tour: Ten large cities of the world

Picture          Scene Seconds Name
-------          ----- ------- ----
tour1-scene1.png     1       8 
tour1-scene2.png     2       6 
tour1-scene3.png     3       6 
tour1-scene4.png     4       6 
```

In der Spalte „Picture“ steht der Name jeder Datei. Wenn das Skript nichts ausgibt, auch keinen Fehler, enthält die Arbeitsmappe keine Tour. Nach einem Fehler kann die Arbeitsmappe trotzdem eine Tour enthalten. Behalten Sie deshalb die Datei. Das Skript kann auch bei einer beschädigten Datei, die eine Tour enthält, nichts ausgeben. Behalten Sie die Datei deshalb auch, wenn es nichts ausgibt. Die Spalte „Name“ ist leer, wenn der Autor der Szene keinen Namen gegeben hat.

Wir haben das Skript mit PowerShell 7.5 unter Linux mit 32 öffentlichen Arbeitsmappen ausgeführt. 29 davon enthalten eine Tour, und das Skript hat jedes ihrer 56 Bilder geschrieben. Unter Windows haben wir es nicht getestet. Es liest keine .xls-Dateien und keine Datei mit einem Kennwort.

Das Skript kann auch eine .xlsb-Datei lesen. Das haben wir nur mit einer kleinen Datei getestet, die wir selbst erstellt haben, und nicht mit einer Datei aus Excel.

## Weg 3: alle Szenen auf einer Seite mit Tour viewer

Tour viewer ist von uns. Es ist kostenlos, es ist eine einzige HTML-Seite, und Ihre Datei bleibt auf Ihrem Computer. Die Seite ist auf Englisch.

1. Öffnen Sie [github.com/oneforge-ai/tour-viewer](https://github.com/oneforge-ai/tour-viewer). Klicken Sie dort auf „Code“ und dann auf „Download ZIP“. Entpacken Sie die ZIP-Datei in einen Ordner.
2. Öffnen Sie `index.html` aus diesem Ordner in einer aktuellen Version von Chrome, Edge, Firefox oder Safari.
3. Wählen Sie Ihre .xlsx- oder .xlsm-Datei aus, oder ziehen Sie sie auf die Seite.
4. Klicken Sie auf „Save these tours as one HTML file“ (diese Touren als eine HTML-Datei speichern). Diese Datei können Sie später ohne Netz und ohne Tour viewer öffnen.
5. Wenn die Seite die Schaltfläche „Save the places and their coordinates (CSV)“ zeigt (die Orte und ihre Koordinaten speichern), klicken Sie auch darauf. Die HTML-Datei enthält diese Orte nicht. Sie kann eine Karte der Orte enthalten, aber ohne Namen und ohne genaue Koordinaten.
6. Um ein Bild als PNG-Datei zu behalten, klicken Sie auf die Schaltfläche „Save the picture of scene 1“ (das Bild von Szene 1 speichern) oder auf die Schaltfläche einer anderen Szene.

Die Schritte 2 bis 6 haben wir in Chromium und Firefox unter Linux getestet. Unter Windows hat niemand die Seite getestet. In unserem Test hatten 13 von 29 Arbeitsmappen mit einer Tour gespeicherte Orte.

## Was Sie mit Weg 2 und Weg 3 nicht bekommen

- Die Bewegung, die Höhen und die Farben auf der Karte. Das kleine Bild kann einen Teil davon zeigen.
- Ein großes Bild. In den 29 Arbeitsmappen, die wir getestet haben, ist jedes gespeicherte Bild 212 × 117 Pixel groß.
- Eine Tour, die jemand als Video exportiert und nicht in der Arbeitsmappe gespeichert hat.

## Welche Ihrer Arbeitsmappen enthalten eine Tour?

`Find-Tours.ps1` aus derselben ZIP-Datei durchsucht einen Ordner und alle seine Unterordner und listet die Arbeitsmappen mit einer Tour auf. In manchen Dateien kann es keine Tour erkennen, zum Beispiel in einer Datei mit einem Kennwort. Eine solche Datei listet es mit dem Grund auf. Die Schritte stehen in [How to use it](find-tours.md) (auf Englisch). Unter Windows haben wir es nicht getestet.

Wir haben diese Seite zuletzt am 25. Dezember 2026 geprüft. Wir stehen in keiner Verbindung zu Microsoft. Excel ist eine Marke von Microsoft. KI-Agenten haben diese Seite geschrieben. KI-Agenten haben sie auch ins Deutsche übersetzt. Niemand mit Deutsch als Muttersprache hat die Übersetzung geprüft.
