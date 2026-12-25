# Find the workbooks that hold a 3D Maps tour

`Find-Tours.ps1` is a PowerShell script. It looks in one folder and in all its subfolders, and it lists the Excel workbooks that hold a tour made with 3D Maps. The page `index.html` of this repository then shows the tours of an .xlsx or .xlsm file.

The script only reads. It writes no file, it does not start Excel, and it sends nothing to a server.

**Tests:** the script is tested with PowerShell 7.5 on Linux, in a container. It is not tested with Windows PowerShell 5.1, and it is not tested on Windows.

## How to use it

1. Download `Find-Tours.ps1`, and read it.
2. Open PowerShell in the folder of the script: in the File Explorer, open the folder, type `powershell` into the address bar, and press Enter. We did not test this step on Windows.
3. Windows can stop a script that comes from the internet. These two lines permit this script, and scripts in this window only:

   ```powershell
   Unblock-File .\Find-Tours.ps1
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
   ```

   If PowerShell asks a question, type the letter for "Yes" (`Y` in English), and press Enter. Nobody tested these lines on Windows, so we did not see this question.

4. Start the script with the folder that you want to search:

   ```powershell
   .\Find-Tours.ps1 'D:\Shared files'
   ```

To save the list as a CSV file:

```powershell
.\Find-Tours.ps1 'D:\Shared files' | Export-Csv tours.csv -NoTypeInformation -Encoding UTF8
```

With PowerShell 7, write `-Encoding utf8BOM` in place of `-Encoding UTF8`. Without this, a program can show wrong letters in the paths.

In some regions, a program that opens the file can show each row in one column. In Excel, then select "Data", and "From Text/CSV", and select the file there.

To save the tours of all these workbooks with one command, use [`Save-Tours.ps1`](save-tours.md).

To see only the workbooks with a tour, without the files that the script did not read:

```powershell
.\Find-Tours.ps1 'D:\Shared files' | Where-Object Tours
```

## What the script gives

The script gives one object for each workbook with a tour, and one for each file or folder that it could not read. A workbook with no tour gives no object, and a folder behind a link gives no object. If the script prints nothing, it found no tour and no problem in the folders that it searched.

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
- **Tours in a workbook with too much data.** The script reads at most 1 GB of the parts `customXml/item<number>.xml` of one workbook after unpacking. `Problem` names the first part that it did not read.
- **Tours in a part that is too complex.** The script stops the read of a part that needs more than approximately 200 MB of memory, or that has an element with more than 10,000 attributes. A tour that 3D Maps made is not near these limits in our three samples. `Problem` names the part.
- **Workbooks with a very long list of parts.** The script reads at most 20 MB of the list of the parts in the ZIP file. It lists the workbook with the reason.
- **Files with a path that is too long for the system.** On Linux the limit is 4,096 bytes. PowerShell gives no error for such a folder, so the script cannot list it.
- **Files in SharePoint or OneDrive that have no copy in a folder.** The script does not use a web service.
- **Other types of files,** for example .xls files, templates (.xltx and .xltm), workbooks in a .zip file, and tours that were exported as a video.
- **Folders behind a symbolic link.** The script does not search them, and it gives no object for them.
- **Files that are a symbolic link.** The script lists each one, and it does not open it, because a link can lead to a different computer.

The script does not list the small files with a name that starts with `~$`. Excel makes them while a workbook is open.

The page reads .xlsx and .xlsm files. It does not read .xlsb files.

## The test

The test needs Docker. It makes its own small workbooks in the container, and it uses no network:

```
docker run --rm --init --network none --cpus 8 --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro mcr.microsoft.com/powershell:7.5-ubuntu-24.04@sha256:042240d57ec9e47e511033b92625a8d95875ee5860af3015992c248b58a8be81 pwsh -NoProfile -File /page/test/find-tours.ps1
```

A second test, `test/find-tours-changed.ps1`, makes 2,400 changed workbooks from a seed, workbooks with unusual parts, and files with unusual names. For each search it checks four rules:

- The search ends in 10 seconds, or in 120 seconds for a workbook with more than 100 MB of tour parts after unpacking.
- The search needs at most 1 GB of memory.
- No command from a file or from a name runs.
- The search finds the good workbooks before and after the unusual one.

Its command is the command above with a different file at the end:

```
docker run --rm --init --network none --cpus 8 --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro mcr.microsoft.com/powershell:7.5-ubuntu-24.04@sha256:042240d57ec9e47e511033b92625a8d95875ee5860af3015992c248b58a8be81 pwsh -NoProfile -File /page/test/find-tours-changed.ps1
```

A third test, `test/find-tours-read-error.ps1`, checks the reason that the script gives when the disk or the network gives an error during a read. Its command has the same form.

A fourth test, `test/refused-read.ps1`, checks the reason that `Find-Tours.ps1` and `Save-Tours.ps1` give when the system refuses a read. Its command has the same form.

The second test prints the seed and the count. `-Seed`, `-First`, and `-Count` at the end of the command select other changes, and `-Only '*attributes'` runs only the unusual parts with such a name.

To read the three sample workbooks with the first test also (`a.xlsx`, `b.xlsx`, and `c.xlsx`, which are not in this repository), add `-v <samples>:/samples:ro` before the name of the image and `/samples` at the end. `<samples>` is the full path of their folder.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.
