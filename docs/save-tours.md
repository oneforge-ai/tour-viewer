# Save the tours of all workbooks in a folder

`Save-Tours.ps1` is a PowerShell script. One command saves the tours of 3D Maps from all workbooks in a folder and in its subfolders. You get one result folder, one page to open, and one list of what is missing.

The script changes no workbook, it does not start Excel, and it sends nothing to a server. It never replaces and never deletes a file.

**Nobody tested this script on Windows, and nobody tested it with Windows PowerShell 5.1.** We tested it with PowerShell 7.5 on Linux, in a container. So try it first with a small folder.

## The three steps

1. Get all files of Tour viewer as one ZIP file, as the [README](../README.md) says, and unpack it. `Save-Tours.ps1` needs `Find-Tours.ps1` in the same folder. Open PowerShell in this folder: in the File Explorer, open the folder, type `powershell` into the address bar, and press Enter. We did not test this step on Windows. Windows can stop a script that comes from the internet. These two lines permit the two scripts, and scripts in this window only:

   ```powershell
   Unblock-File .\Find-Tours.ps1, .\Save-Tours.ps1
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
   ```

   If PowerShell asks a question, type the letter for "Yes" (`Y` in English), and press Enter. Nobody tested these lines on Windows, so we did not see this question.

2. Give the folder with the workbooks, and a name for the result folder. The script makes this folder, so nothing with this name can exist:

   ```powershell
   .\Save-Tours.ps1 'D:\Shared files' 'D:\Saved tours'
   ```

3. Open `index.html` in the result folder. If the page has the part "What is missing", read it first.

## What you see

This is the real output of our test on Linux. The example folder has five workbooks: two with a tour, one with no tour, one damaged file, and one with a password.

```text
Pictures         : 3
SomethingMissing : 2
Page             : /tmp/example/Saved tours/index.html
MissingList      : /tmp/example/Saved tours/not-saved.csv
Workbooks        : 5 read: 2 saved, 1 with no tour, 2 not saved
```

The last line counts each workbook one time. The page shows the same four numbers:

- **Read:** all files with the extension .xlsx, .xlsm, or .xlsb that the script found, or all files of your list.
- **Saved:** workbooks with a folder in the result. If only a part is missing, the workbook counts as saved, and the list names the part.
- **With no tour:** the script found no tour in the file, so it saved nothing.
- **Not saved:** files that the script could not read, or tours that it could not save. The list gives the reason. If a write fails, the result can keep a folder of this workbook with only a part of its files. The page does not show this folder.

The result folder has these files:

```text
index.html
not-saved.csv
Sales 2024-2/places.csv
Sales 2024-2/scenes.csv
Sales 2024-2/tour1-scene1.png
Sales 2024-2/tour1-scene2.png
Stores _1-1/scenes.csv
Stores _1-1/tour1-scene1.png
```

| File | What it holds |
|---|---|
| `index.html` | All workbooks and tours, with the pictures, the texts, and a link to each file. It needs no network. |
| `not-saved.csv` | Each file or folder with something missing, and the reason. The page shows the same list. |
| `scenes.csv` | One row for each scene: the tour, the names, the texts, the seconds, the name of the picture, and if the scene uses data |
| `places.csv` | The places that Excel saved, with their coordinates. [Save the places](places.md) tells what they are. |
| `tour1-scene1.png` | The picture that Excel saved for the scene, with no change. If the end of the picture is absent, the list says so. |

Each workbook has its own folder. The number at the end counts up, so two workbooks with the same name have two folders.

**The script writes `index.html` last. If this page is absent or not complete, the run did not end.** A complete page ends with the sentence "Excel is a trademark of Microsoft."

A text such as `-1` becomes `'-1` in the CSV files. Without this mark, Excel can read a text that starts with `=`, `+`, `-`, or `@` as a formula.

The list of the example has two files:

```text
"File","Reason"
"Copy of Sales.xlsx","the ZIP file is damaged"
"Salaries.xlsx","the file has a password, or it is an old .xls file"
```

The list does not name a workbook with no tour, such as `Budget.xlsx` in the example.

## Run it again

Each run saves all tours again, into a new folder. So give a new name each time, for example with the date:

```powershell
.\Save-Tours.ps1 'D:\Shared files' 'D:\Saved tours 2027-02-01'
```

If a file, a folder, or a link with this name exists, the script stops. This is its text for the example, a second time:

```text
Something with the name of the output folder exists. Nothing is written. Each run makes a new folder, so give a new name: /tmp/example/Saved tours
```

**After a stop in the middle,** the folder has only a part of the tours, and it has no complete `index.html`. Start the script again with a new name.

**To delete an old result,** first read "What is missing" in the new result, if the page has this part. Then delete the old folder by hand, in the File Explorer. The script does not do this. An old result can hold the only copy of a tour, if its workbook is gone or damaged now.

To save only some workbooks, make a list with [`Find-Tours.ps1`](find-tours.md). Remove the other rows from the list before the second command. Use a text editor, not Excel. The script needs commas between the columns and the encoding UTF-8, and we did not test a list that Excel saved:

```powershell
.\Find-Tours.ps1 'D:\Shared files' | Export-Csv tours.csv -NoTypeInformation -Encoding UTF8
.\Save-Tours.ps1 'D:\Shared files' 'D:\Some tours' -List tours.csv
```

## The time and the disk space

- **Disk space:** 29 public workbooks with 56 scenes gave 2 MB. This is approximately 70 KB for each workbook with a tour.
- **Time:** a folder with 1,000 files, 29 of them with a tour, needed 9 seconds and 225 MB of memory in our container. Each run needs this time again. We did not test a folder on a different computer. It can need much more time.

## Who can read the result

The result folder holds names, texts, pictures, and coordinates from the workbooks. A person who can read this folder sees them, also if this person cannot open the workbook. So put the result into a place with the correct permissions.

The script writes no name of your computer or your account, and no path above the folder that you gave. It cannot know what is in the names of your files, or in the texts of a tour.

## What the script cannot save

- **The movement of a tour.** Only a video from Excel has it. [The guide](../keep-your-tours.html) gives the steps.
- **A large picture.** Excel saved one small picture for each scene. Each one was 212 × 117 pixels in our 29 workbooks.
- **The rows of the data, the colors, the heights, and the custom maps.** They stay in the workbook, so keep the workbook too.
- **Files that `Find-Tours.ps1` cannot read,** for example files with a password, .xls files, and files that are only in the cloud. [Its limits](find-tours.md#what-the-script-does-not-find) are also the limits of this script. If it can see the file, the list gives the reason.
- **Very large parts.** The script reads parts of at most 20 MB, and approximately 100 MB of one workbook. The largest part of a tour in our 29 workbooks has 1 MB. It saves at most 2,000 scenes of one tour, 100,000 places of one workbook, and approximately 20 MB of text in one `scenes.csv`. It saves no picture with a side of more than 2,048 pixels. The list names what is above a limit.

The tours of one workbook have the order of their parts in the file. This order can be different from the order in Excel.

## The place of the result folder

The result folder can be inside the folder with the workbooks. The script searches for workbooks before it makes the result folder, and the result holds no workbook. A different folder is better, because the result then has its own permissions.

Use a short path for the result folder, for example `D:\Tours`. Windows can refuse a path that is too long. We did not test this.

## The test

The tests need Docker, and they use no network. The first one makes its own workbooks: damaged files, names that a person made to harm, very long paths, and a folder with 1,000 files. It writes a result for the last test into `<pages>`, the full path of an empty folder:

```
docker run --rm --init --network none --cpus 4 --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro -v <pages>:/pages mcr.microsoft.com/powershell:7.5-ubuntu-24.04@sha256:042240d57ec9e47e511033b92625a8d95875ee5860af3015992c248b58a8be81 pwsh -NoProfile -File /page/test/save-tours.ps1 -Pages /pages
```

A test of the limits makes small files that hold very much data. It needs approximately 1 minute:

```
docker run --rm --init --network none --cpus 4 --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro mcr.microsoft.com/powershell:7.5-ubuntu-24.04@sha256:042240d57ec9e47e511033b92625a8d95875ee5860af3015992c248b58a8be81 pwsh -NoProfile -File /page/test/save-tours-limits.ps1
```

A third test, `test/save-tours-again.ps1`, checks the list of missing things, the sentence about a cut text, and the limit of one workbook. Its command has the same form.

The next one opens the result of the first test in Chromium and in Firefox. `<library>` is the same folder as in [the tests](tests.md):

```
docker run --rm --init --network none --shm-size 1g --user $(id -u):$(id -g) -e HOME=/tmp -v "$PWD":/page:ro -v <library>:/node_modules/playwright-core:ro -v <pages>:/pages:ro mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 node /page/test/save-tours-browsers.mjs /pages
```

The first test can also save the tours of 32 public workbooks, which are not in this repository. Add `-v <samples>:/samples:ro` before the name of the image, and `-Samples /samples` at the end.

This project is not affiliated with Microsoft. Excel is a trademark of Microsoft.

## What do you need that this script does not do?

For example: a map file, a report with the owner of each file, or an answer in one day. Open an issue in this repository. Write what you need, and the count of your files. Do not write data of your company into it: other people can read an issue.
