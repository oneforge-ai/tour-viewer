# Find the workbooks that hold a 3D Maps tour

`Find-Tours.ps1` is a PowerShell script. It looks in one folder and in all its subfolders, and it lists the Excel workbooks that hold a tour made with 3D Maps. The page `index.html` of this repository then shows the tours of an .xlsx file.

The script only reads. It writes no file, it does not start Excel, and it sends nothing to a server.

**Tests:** the script is tested with PowerShell 7.5 on Linux, in a container. It is not tested with Windows PowerShell 5.1, and it is not tested on Windows.

## How to use it

1. Download `Find-Tours.ps1`, and read it.
2. Open PowerShell in the folder of the script.
3. Windows can stop a script that comes from the internet. These two lines permit this script, and scripts in this window only:

   ```powershell
   Unblock-File .\Find-Tours.ps1
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
   ```

4. Start the script with the folder that you want to search:

   ```powershell
   .\Find-Tours.ps1 'D:\Shared files'
   ```

To save the list as a CSV file:

```powershell
.\Find-Tours.ps1 'D:\Shared files' | Export-Csv tours.csv -NoTypeInformation -Encoding UTF8
```

To see only the workbooks with a tour, without the files that the script did not read:

```powershell
.\Find-Tours.ps1 'D:\Shared files' | Where-Object Tours
```

## What the script gives

The script gives one object for each workbook with a tour, and one for each file or folder that it did not read. A workbook with no tour gives no object. If the script prints nothing, it found no tour and no problem.

| Name | Meaning |
|---|---|
| `Path` | The full path of the file |
| `Tours` | The number of tours. It is empty when the script did not read the file. |
| `Scenes` | The number of scenes in all tours of the file |
| `LastWriteTime` | The date of the last change of the file |
| `Problem` | Empty, or the reason why the script did not read the file or a part of it |

An example, from the files that the test makes, with `Sort-Object Path`. The folder also has a workbook with no tour, `Budget.xlsx`, and the script does not list it:

```text
Path          : /tmp/workbooks/example/Copy of Sales.xlsx
Tours         :
Scenes        :
LastWriteTime : 5/17/2024 9:30:00 AM
Problem       : not read: the ZIP file is damaged

Path          : /tmp/workbooks/example/old/Stores [1].xlsm
Tours         : 1
Scenes        : 2
LastWriteTime : 5/17/2024 9:30:00 AM
Problem       :

Path          : /tmp/workbooks/example/Sales 2024.xlsx
Tours         : 2
Scenes        : 7
LastWriteTime : 5/17/2024 9:30:00 AM
Problem       :
```

## What the script reads

- It reads files with the extension .xlsx, .xlsm, or .xlsb.
- A workbook is a ZIP file. A tour is a part `customXml/item<number>.xml` in it, with the root element `Tour` and the namespace `http://microsoft.data.visualization.engine.tours/1.0`. The script also accepts a different version number at the end of the namespace.
- It opens each file so that a different program can use the file at the same time.

## What the script does not find

- **Files that are only in the cloud,** for example files of OneDrive that are not on the disk. A read would start a download. The script lists each one with "not read: the file is only in the cloud".
- **Files with a password.** The script lists each one with the reason, but it cannot see if the file holds a tour.
- **Parts that are larger than 300 MB** after unpacking. The script names each one in `Problem`.
- **Files in SharePoint or OneDrive that have no copy in a folder.** The script does not use a web service.
- **Other types of files,** for example .xls files, templates (.xltx and .xltm), workbooks in a .zip file, and tours that were exported as a video.
- **Folders behind a symbolic link.**

The script does not list the small files with a name that starts with `~$`. Excel makes them while a workbook is open.

The page does not read .xlsb files, and its file dialog shows .xlsx files only. You can drop an .xlsm file on the page.

## The test

The test needs Docker. It makes its own small workbooks in the container, and it uses no network:

```
docker run --rm --init --network none --cpus 8 --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro mcr.microsoft.com/powershell:7.5-ubuntu-24.04@sha256:042240d57ec9e47e511033b92625a8d95875ee5860af3015992c248b58a8be81 pwsh -NoProfile -File /page/test/find-tours.ps1
```

To read the three sample workbooks also (`a.xlsx`, `b.xlsx`, and `c.xlsx`, which are not in this repository), add `-v <samples>:/samples:ro` before the name of the image and `/samples` at the end. `<samples>` is the full path of their folder.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.
