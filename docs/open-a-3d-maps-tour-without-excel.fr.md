# Comment ouvrir une visite guidée 3D Maps d'Excel sans Excel

Votre classeur affiche « Des visites guidées 3D Maps sont disponibles dans ce classeur. Ouvrez 3D Maps pour modifier ou lire les visites guidées. » Mais 3D Maps (Cartes 3D) est désactivé, ou vous n'avez pas Excel pour Windows. La visite guidée est toujours dans le fichier. Un fichier .xlsx ou .xlsm est un fichier ZIP. Il contient les textes de chaque scène et une petite image de celle-ci.

| Ce que vous voulez | Méthode | Ce qu'il vous faut |
|---|---|---|
| La visite guidée en vidéo, avec son mouvement | [Méthode 1](#méthode-1--une-vidéo-depuis-excel) | Excel pour Windows, avant que Microsoft ne retire 3D Maps |
| Les images des scènes, sans autre programme | [Méthode 2](#méthode-2--les-images-avec-powershell) | PowerShell |
| Les images, les textes, les colonnes de données et des cartes simples sur une seule page | [Méthode 3](#méthode-3--toutes-les-scènes-sur-une-page-avec-tour-viewer) | Un navigateur récent |

Faites d'abord une copie du classeur. N'utilisez que la copie.

## Méthode 1 : une vidéo depuis Excel

Seul Excel peut lire la visite guidée : une vidéo est donc la meilleure copie. Nous n'avons pas testé cette méthode, car elle nécessite Windows et Excel.

1. Si Excel affiche « This command is currently disabled » (c'est-à-dire : cette commande est actuellement désactivée), lisez cette page de Microsoft (lien en anglais) : [3D Maps is disabled by default in Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-disabled-by-default-in-excel-for-windows). Elle explique comment réactiver 3D Maps et quelle protection vous perdez. Au travail, demandez d'abord à votre administrateur informatique.
2. Exportez la visite guidée comme l'explique cette page de Microsoft (lien en anglais) : [3D Maps is being retired from Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-being-retired-from-excel-for-windows).
3. Désactivez de nouveau 3D Maps.

Dans Excel pour Microsoft 365, Microsoft prévoit de commencer le retrait à la mi-mars 2027. Après cela, cette méthode n'y fonctionnera plus. Dans Excel 2024, 2021 et 2019, 3D Maps cessera aussi de fonctionner, mais les pages de Microsoft ne donnent pas de date.

## Méthode 2 : les images avec PowerShell

Ce script lit le classeur et n'y change rien. Il écrit un fichier PNG pour chaque scène.

1. Créez un nouveau dossier. Mettez-y la copie du classeur. Windows peut masquer l'extension d'un nom de fichier, par exemple `.xlsx`. Pour la voir, sélectionnez « Afficher », encore « Afficher », puis « Extensions de noms de fichiers » dans l'Explorateur de fichiers. Ces mots viennent d'[une page de Microsoft](https://support.microsoft.com/fr-fr/windows/common-file-name-extensions-in-windows-da4a4430-8e76-89c5-59f7-1cdbbc75cb01). Personne ne les a testés sous Windows. Donnez ensuite à la copie le nom `my-workbook.xlsx`, même si c'était un fichier .xlsm ou .xlsb. Si le script ne trouve pas le fichier, cherchez un nom avec deux extensions, par exemple `my-workbook.xlsx.xlsm`. Supprimez la deuxième extension.
2. Ouvrez PowerShell dans ce dossier : ouvrez le dossier dans l'Explorateur de fichiers, tapez `powershell` dans la barre d'adresse, puis appuyez sur Entrée. Nous n'avons pas testé cette étape sous Windows.
3. Collez ce texte, puis appuyez sur Entrée :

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

Pour le classeur d'exemple de Tour viewer, le script affiche ce tableau :

```text
   Tour: Ten large cities of the world

Picture          Scene Seconds Name
-------          ----- ------- ----
tour1-scene1.png     1       8 
tour1-scene2.png     2       6 
tour1-scene3.png     3       6 
tour1-scene4.png     4       6 
```

La colonne « Picture » contient le nom de chaque fichier. Si le script n'affiche rien, pas même une erreur, le classeur ne contient aucune visite guidée. Après une erreur, le classeur peut quand même contenir une visite guidée : gardez donc le fichier. Le script peut aussi ne rien afficher pour un fichier endommagé qui contient une visite guidée. Gardez donc aussi le fichier quand il n'affiche rien. La colonne « Name » est vide quand l'auteur n'a pas donné de nom à la scène.

Nous avons exécuté le script avec PowerShell 7.5 sous Linux, sur 32 classeurs publics. 29 d'entre eux contiennent une visite guidée, et le script a écrit chacune de leurs 56 images. Nous ne l'avons pas testé sous Windows. Il ne lit pas les fichiers .xls, ni un fichier protégé par un mot de passe.

Le script peut aussi lire un fichier .xlsb. Nous l'avons testé seulement avec un petit fichier que nous avons créé, et non avec un fichier d'Excel.

## Méthode 3 : toutes les scènes sur une page avec Tour viewer

Tour viewer est notre programme. Il est gratuit, il tient en une seule page HTML, et votre fichier reste sur votre ordinateur. La page est en anglais.

1. Sur [github.com/oneforge-ai/tour-viewer](https://github.com/oneforge-ai/tour-viewer), cliquez sur « Code », puis sur « Download ZIP ». Décompressez le fichier ZIP dans un dossier.
2. Ouvrez `index.html` depuis ce dossier dans une version récente de Chrome, Edge, Firefox ou Safari.
3. Sélectionnez votre fichier .xlsx ou .xlsm, ou déposez-le sur la page.
4. Cliquez sur « Save these tours as one HTML file » (enregistrer ces visites guidées dans un seul fichier HTML). Vous pourrez ouvrir ce fichier plus tard sans réseau et sans Tour viewer.
5. Si la page affiche le bouton « Save the places and their coordinates (CSV) » (enregistrer les lieux et leurs coordonnées), cliquez aussi dessus. Le fichier HTML ne contient pas ces lieux. Il peut contenir une carte de ces lieux, mais sans noms et sans coordonnées exactes.
6. Pour garder une image dans un fichier PNG, cliquez sur le bouton « Save the picture of scene 1 » (enregistrer l'image de la scène 1), ou sur le bouton d'une autre scène.

Nous avons testé les étapes 2 à 6 dans Chromium et Firefox sous Linux. Personne n'a testé la page sous Windows. Dans notre test, 13 des 29 classeurs avec une visite guidée contenaient des lieux enregistrés.

## Ce que les méthodes 2 et 3 ne vous donnent pas

- Le mouvement, les hauteurs et les couleurs sur la carte. La petite image peut en montrer une partie.
- Une grande image. Chaque image enregistrée mesure 212 × 117 pixels dans les 29 classeurs que nous avons testés.
- Une visite guidée que quelqu'un a exportée en vidéo sans l'enregistrer dans le classeur.

## Lesquels de vos classeurs contiennent une visite guidée ?

`Find-Tours.ps1`, dans le même fichier ZIP, parcourt un dossier et tous ses sous-dossiers, et dresse la liste des classeurs avec une visite guidée. Dans certains fichiers, il ne peut pas voir une visite guidée, par exemple dans un fichier protégé par un mot de passe. Il indique un tel fichier dans la liste, avec la raison. Les étapes sont dans [How to use it](find-tours.md) (en anglais). Nous ne l'avons pas testé sous Windows.

Nous avons vérifié cette page pour la dernière fois le 25 décembre 2026. Nous ne sommes pas affiliés à Microsoft. Excel est une marque de Microsoft. Des agents d'IA ont écrit cette page. Des agents d'IA l'ont aussi traduite en français. Aucune personne de langue maternelle française n'a vérifié la traduction.
