# Check it yourself: the file stays on your computer

The page `index.html` reads your workbook in your browser, and it sends nothing to a server. You can confirm this in three ways. You need no special program.

You can do the first two ways with the example of the page, before you use a file of your own: click "Show an example".

## 1. Open the page with the network off

1. Save `index.html` on your computer.
2. Turn off the network: turn off Wi-Fi, and remove the network cable.
3. Open `index.html` in your browser, and select your workbook.
4. The page shows the tours. So it does not need a server.
5. Close the tab. Then turn on the network again.

The page saves nothing in the browser. After you close the tab, no part of the page runs.

## 2. Look at the network list of the browser

1. Open `index.html` in Chrome, Edge, or Firefox.
2. Press F12, and select the tab "Network".
3. Load the page again, so that the list starts from zero.
4. Select your workbook, and click "Save these tours as one HTML file".
5. Look at the address of each line in the list.

You can see the file `index.html` from your computer, and addresses that start with `data:` or `blob:`. These are the saved pictures and the saved copy, and they are already in your browser. No address starts with `http:` or `https:`.

## 3. Read the policy line of the page

Open `index.html` in a text editor. Near the start, you find this line. In your file, a hash of 44 characters is in the place of each `…`:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; img-src data:; base-uri 'none'; form-action 'none'">
```

This is a Content-Security-Policy. The browser obeys it, also if the script of the page tries a different thing:

| Part | Meaning |
|---|---|
| `default-src 'none'` | The page can load no picture, script, style, frame, or other file, and it cannot use `fetch` or a WebSocket, if no other part permits it. |
| `script-src 'sha256-…'` | Only the one script with this hash can run. If a person changes the script and not the hash, the browser does not run it. |
| `style-src 'sha256-…'` | The same for the style. |
| `img-src data:` | A picture can come only from data that is already in the page. |
| `base-uri 'none'` | The page cannot change the base of its addresses. |
| `form-action 'none'` | The page can send no form. |

The policy does not control everything. It does not stop a link, or a script that opens a different address. In some browsers it does not stop a WebRTC connection. So also search the file for `http:`, `https:`, `location`, `RTCPeerConnection`, and `refresh`. You find none of them. At its end, the page shows one address as text: the address of its licence, with no `https://`. It is not a link, and the page does not open it.

## Compare the sha256 of your copy

The sha256 is a number that changes when a file changes. The `index.html` of this version of the repository has this sha256:

```text
5b6d419d8363bfb0bf73fdf9bb20fe66893dd335474ed66fb5a7c7a091547ed3
```

On Windows, open PowerShell in the folder of the file: in the File Explorer, open the folder, type `powershell` into the address bar, and press Enter. We did not test this step on Windows. Then use this command:

```powershell
Get-FileHash .\index.html
```

`Get-FileHash` uses SHA256 if you name no other algorithm, and it prints capital letters. This command compares the two values, and it prints `True` or `False`:

```powershell
(Get-FileHash .\index.html).Hash -eq '5b6d419d8363bfb0bf73fdf9bb20fe66893dd335474ed66fb5a7c7a091547ed3'
```

On Linux, use `sha256sum index.html`. On a Mac, use `shasum -a 256 index.html`.

If the value is different, you have a different version, or a program changed the file. For example, `git` on Windows can change the line ends when it makes a copy of a repository.

## What these checks do not show

- The same value shows that your copy is the file of this repository. It does not show that the file is good. The three ways above show what the page does.
- An extension of your browser can read a page that you open. The page cannot stop this.
