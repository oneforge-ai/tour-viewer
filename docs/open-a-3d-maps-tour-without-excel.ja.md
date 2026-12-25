# Excel の 3D Maps ツアーを Excel なしで開く方法

ブックの中に Excel からの案内が表示されています。このブックには 3D Maps(3D マップ)のツアーが含まれていて、編集や再生をするには 3D Maps を開く必要がある、という内容です。しかし、3D Maps が無効になっているか、Windows 版の Excel がありません。それでも、ツアーはファイルの中に残っています。.xlsx ファイルと .xlsm ファイルは ZIP ファイルです。その中に、各シーンのテキストと、シーンごとに 1 枚の小さな画像が入っています。

| ほしいもの | 方法 | 用意するもの |
|---|---|---|
| 動きのあるツアーの動画 | [方法 1](#方法-1-excel-から動画を作る) | Windows 版の Excel(Microsoft が 3D Maps を廃止する前) |
| シーンの画像(ほかのプログラムは不要) | [方法 2](#方法-2-powershell-で画像を取り出す) | PowerShell |
| 画像、テキスト、データの列、簡単な地図を 1 つのページで | [方法 3](#方法-3-tour-viewer-ですべてのシーンを-1-ページに表示する) | 最新のブラウザー |

最初にブックのコピーを作ってください。作業にはコピーだけを使ってください。

## 方法 1: Excel から動画を作る

ツアーを再生できるのは Excel だけです。そのため、動画が最もよいコピーになります。この方法は Windows と Excel が必要なため、私たちはテストしていません。

1. Excel に「This command is currently disabled」(このコマンドは現在無効です、という意味)と表示される場合は、Microsoft の次のページを読んでください(リンク先は英語): [3D Maps is disabled by default in Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-disabled-by-default-in-excel-for-windows)。3D Maps をもう一度有効にする方法と、それによって失われる保護が説明されています。職場では、先に IT 管理者に相談してください。
2. Microsoft の次のページの説明に従って、ツアーをエクスポートしてください(リンク先は英語): [3D Maps is being retired from Excel for Windows](https://support.microsoft.com/en-us/excel/3d-maps-is-being-retired-from-excel-for-windows)。
3. 3D Maps をもう一度無効にしてください。

Microsoft 365 の Excel では、Microsoft は 2027 年 3 月中旬に廃止を開始する予定です。その後は、Microsoft 365 の Excel でこの方法は使えません。Excel 2024、2021、2019 でも 3D Maps は動作しなくなりますが、Microsoft のページにその日付はありません。

## 方法 2: PowerShell で画像を取り出す

このスクリプトはブックを読み取るだけで、ブックの内容は何も変更しません。シーンごとに PNG ファイルを 1 つ書き出します。

1. 新しいフォルダーを作り、ブックのコピーを入れてください。Windows は `.xlsx` などの拡張子を表示しない場合があります。表示するには、エクスプローラーで「表示」、「表示」、「ファイル名拡張子」の順に選択してください。この操作は [Microsoft のページ](https://support.microsoft.com/ja-jp/windows/common-file-name-extensions-in-windows-da4a4430-8e76-89c5-59f7-1cdbbc75cb01) によるもので、Windows では誰もテストしていません。次に、元が .xlsm ファイルや .xlsb ファイルの場合も、コピーの名前を `my-workbook.xlsx` にしてください。スクリプトがファイルを見つけられない場合は、`my-workbook.xlsx.xlsm` のように拡張子が 2 つ付いた名前がないか確認し、2 つ目の拡張子を削除してください。
2. このフォルダーで PowerShell を開いてください。エクスプローラーでこのフォルダーを開き、アドレス バーに `powershell` と入力して、Enter キーを押します。この手順は Windows ではテストしていません。
3. 次のテキストを貼り付けて、Enter キーを押してください。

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

Tour viewer のサンプル ブックでは、次の表が表示されます。

```text
   Tour: Ten large cities of the world

Picture          Scene Seconds Name
-------          ----- ------- ----
tour1-scene1.png     1       8 
tour1-scene2.png     2       6 
tour1-scene3.png     3       6 
tour1-scene4.png     4       6 
```

「Picture」列には各ファイルの名前が入ります。何も表示されず、エラーも表示されない場合、そのブックにツアーは入っていません。エラーが表示された場合は、ブックにツアーが入っている可能性があるので、ファイルを残しておいてください。ツアーが入っているブックでも、ファイルが壊れていると、何も表示されないことがあります。そのため、何も表示されない場合も、ファイルを残しておいてください。作成者がシーンに名前を付けていない場合、「Name」列は空です。

私たちは Linux 上の PowerShell 7.5 で、公開されている 32 個のブックに対してこのスクリプトを実行しました。そのうち 29 個にツアーがあり、スクリプトは 56 枚の画像をすべて書き出しました。Windows ではテストしていません。.xls ファイルとパスワード付きのファイルは読み取れません。

このスクリプトは .xlsb ファイルも読み取れます。ただし、テストに使ったのは私たちが作った小さなファイルだけです。Excel で作ったファイルではテストしていません。

## 方法 3: Tour viewer ですべてのシーンを 1 ページに表示する

Tour viewer は私たちが作っています。無料で、1 つの HTML ページだけでできていて、ファイルはお使いのコンピューターの外に出ません。ページの表示は英語です。

1. [github.com/oneforge-ai/tour-viewer](https://github.com/oneforge-ai/tour-viewer) で「Code」をクリックし、次に「Download ZIP」をクリックしてください。ZIP ファイルを 1 つのフォルダーに展開してください。
2. このフォルダーの `index.html` を、新しいバージョンの Chrome、Edge、Firefox、Safari のいずれかで開いてください。
3. .xlsx ファイルまたは .xlsm ファイルを選択するか、ページにドロップしてください。
4. 「Save these tours as one HTML file」(これらのツアーを 1 つの HTML ファイルとして保存)をクリックしてください。このファイルは、後でネットワークも Tour viewer も使わずに開けます。
5. ページに「Save the places and their coordinates (CSV)」(場所とその座標を保存)ボタンが表示された場合は、それもクリックしてください。HTML ファイルにはこれらの場所は入りません。これらの場所を示す地図が入ることはありますが、場所の名前と正確な座標は含まれません。
6. 画像を PNG ファイルとして残すには、「Save the picture of scene 1」(シーン 1 の画像を保存)ボタン、または別のシーンのボタンをクリックしてください。

手順 2 から 6 は、Linux 上の Chromium と Firefox でテストしました。Windows では、このページを誰もテストしていません。このテストでは、ツアーのある 29 個のブックのうち 13 個に、保存された場所がありました。

## 方法 2 と方法 3 では得られないもの

- 動き、高さ、地図の色。小さな画像にその一部が見えることはあります。
- 大きな画像。テストした 29 個のブックでは、保存されている画像はすべて 212 × 117 ピクセルです。
- 誰かが動画としてエクスポートし、ブックには保存しなかったツアー。

## どのブックにツアーが入っていますか

同じ ZIP ファイルにある `Find-Tours.ps1` は、フォルダーとそのすべてのサブフォルダーを調べて、ツアーのあるブックを一覧にします。パスワード付きのファイルなど、一部のファイルではツアーを見つけられません。そのようなファイルは、理由と一緒に一覧に表示されます。手順は [How to use it](find-tours.md)(英語)にあります。Windows ではテストしていません。

このページを最後に確認した日は 2026 年 12 月 25 日です。私たちは Microsoft と提携関係にありません。Excel は Microsoft の商標です。このページは AI エージェントが書きました。日本語への翻訳も AI エージェントが行いました。日本語を母語とする人は、この翻訳を確認していません。
