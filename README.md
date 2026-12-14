# XLSX & CSV Viewer

Open Excel workbooks in your editor. Find a record, check its original value and copy it into code. Free, offline and read-only.

![An XLSX order report with worksheet tabs and formatted prices](https://raw.githubusercontent.com/nullm0nk/vscode-excel-viewer/main/media/orders.png)

## Open a spreadsheet

- **XLSX** — Click a saved workbook in Explorer. Use the tabs along the bottom to switch sheets. No Excel installation required.
- **CSV and TSV** — Keep editing text as usual. Right-click the file in Explorer and choose **Open Table Preview** to see the saved data alongside it. For a full-width view use **Reopen Editor With… → Table Preview**. UTF-8 only.
- **Seeing a binary warning?** After installing or starting the editor, use **Reopen Editor With… → XLSX Viewer**. A first launch can open the text editor too early. To choose this viewer for future workbooks, use **Configure default editor for '*.xlsx'** in that picker. Existing preferences take precedence.

## Find a record and check its value

Click the grid, press **Ctrl+F** and search the whole sheet. Select an address to see the stored value, number format or saved formula result. Here the match at A1001 is text, so the leading zeros matter.

![A1001 found below the initial viewport with the exact identifier 00002233](https://raw.githubusercontent.com/nullm0nk/vscode-excel-viewer/main/media/find.png)

Press **Escape** to return to the grid. **Shift+End** selects through the last column. Choose **JSON** to keep identifiers as strings, even with duplicate or missing headers. Paste into your code.

![Selected order and the copied JSON pasted into an editor below it](https://raw.githubusercontent.com/nullm0nk/vscode-excel-viewer/main/media/copy.png)

## Find and select

- Find counts matching cells once across the active sheet in view order, including off-screen cells. Matching is case-insensitive on stored or displayed text. Filters restrict the search. Enter and Shift+Enter in Find move forward and back, wrapping at either end. Escape returns to the grid.
- Click a column letter to cycle sorting or open **Filter** for a column or all-column substring match. Row 1 stays first and searchable unless you turn off **Row 1 headers**. Excel numbers sort numerically within parser precision, text sorts lexically and empty keys stay last. Ties retain source order. **Reset** clears search, sort and filter. Row numbers and inspector addresses always refer to the source.
- Drag a column edge to resize. Click a cell and expand its address for details. Use arrows, Page Up/Down, Home and End to move. Drag across cells or hold Shift while moving to select a rectangle. Shift+Space selects a row. Switching sheets or reloading clears the selection and query.

## Copy exactly

Ctrl+C or **Copy TSV** copies only the rectangle in view order. Rows use LF, fields use tabs and fields containing tabs, line breaks or quotes are double-quoted with internal quotes doubled. Empty, absent and unsaved results can look alike in TSV. Formula-like text can run when pasted into a spreadsheet. Confirm the warning only for trusted data.

**JSON** preserves column positions with ordered arrays. For example, `{"headers":["Note","Note",""],"rows":[["Priority, local"," spaced ",""]]}`. Headers contain the selected columns of source row 1 in stored form, or null with headers off. The rows array includes row 1 only when selected. Delimited values are decoded strings, including whitespace, without source quoting. Missing cells are null, explicit blanks are `{"blank":true}` where detectable and empty strings stay `""`.

For Excel, **Stored** is the default. Numbers and booleans retain their types. Unsafe integers and numeric spellings that would change on conversion use `{"number":"original digits"}`. Non-finite numeric input is rejected. Errors use `{"error":"#DIV/0!"}`. Formulas use `{"formula":"A1+1","cached":3}` or `{"formula":"A1+1","missingCache":true}`. **Displayed** copies formatted text instead of stored scalar values. Use Stored JSON for fidelity. No mode restores precision Excel already lost. Copy up to 50,000 cells and 2 MiB at once.

## Windows clipboard options

On local Windows x64, **Copy Table** places the selected rectangle on the clipboard as both a formatted HTML table and plain TSV. It copies displayed values in view order, with source row 1 styled as headers when selected and header mode is on. Duplicate and empty labels stay in separate cells. Excel and other receiving applications may reinterpret pasted values. In testing, Excel converted the identifier `00001237` to `1237`. Use Stored JSON when exact typed data matters.

Turn on **Private Copy** before copying TSV, JSON or a table to request exclusion from Windows clipboard history and cloud clipboard sync. Other apps can still read the current clipboard, and receiving apps can retain pasted data. A private copy failure does not retry as an ordinary copy.

Native copy requires the bundled Windows x64 module. The controls appear when it loads. Portable TSV and JSON are available across supported desktop editors. HTML is limited to 4 MiB in addition to the existing 2 MiB and 50,000-cell selection limits.

![Private Copy with a selected spreadsheet row](https://raw.githubusercontent.com/nullm0nk/vscode-excel-viewer/main/media/windows-copy.png)

[See a formatted paste in Edge](https://raw.githubusercontent.com/nullm0nk/vscode-excel-viewer/main/media/windows-paste.png).

## Preview boundaries

- Local files only in desktop windows. No editing, macros, formula evaluation, or link fetching. Excel formulas use saved results, which may be stale. Hidden sheets are skipped. Hidden rows and columns within visible sheets can appear. This is a grid of values, without charts, merged layout or workbook styling.
- CSV samples comma, semicolon, tab and pipe separators, preferring commas. TSV defaults to tabs. Check ambiguous input and override the separator under Filter. Rows retain their original positions, including the first row. Blank labels and duplicate fields stay separate. Cells are single-line previews. Hover for more text. Very long values may be visibly clipped in the preview.
- Up to 12 MiB per file, 100,000 rows and 1,024 columns per sheet, 1,000,000 delimited fields or 250,000 stored workbook cells. Additional limits on records, archive contents, parse time and memory can stop a preview earlier. Unsupported, encrypted and malformed files can fail to load. Use a smaller plain XLSX or UTF-8 copy.
- Up to 64 worksheets, 512 archive entries and 32 MiB uncompressed workbook data. The load timeout is 15 seconds. Use a local desktop window outside remote sessions. The viewer can run in Restricted Mode. XLS and XLSM are unsupported.
- The preview reads the saved version, excluding unsaved text. Disk changes reload the preview. Use the reload button to retry after a failed save.

## Help and privacy

[Report a problem](https://github.com/nullm0nk/vscode-excel-viewer/issues) with editor, OS and extension versions, file type, approximate size, expected result and reproduction steps. Share a small synthetic example. Keep private spreadsheets and credentials out of reports.

[Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)

This independent viewer supports values from Microsoft Excel .xlsx files. It is unaffiliated with Microsoft.

<details>
<summary>Run the synthetic demo or build from source</summary>

## Try the development build

Use a trusted local checkout, Node 22.14 or later, npm and desktop VS Code or VSCodium 1.143 or later. With npm 12, allow the one direct download from the official SheetJS CDN for the locked parser.

```sh
npm ci --ignore-scripts --allow-remote=root
npm run demo
code --new-window --extensionDevelopmentPath="$PWD" "$PWD/.test-data"
```

On Linux, use `codium` in place of `code` for VSCodium. Alternatively, run **Inspect synthetic spreadsheets** with F5 from the repository. You can keep the workspace in Restricted Mode. The demo leaves an existing `.test-data` directory untouched.

1. Once the host has started, click **orders.xlsx** in Explorer. Press Ctrl+F in the viewer and type `00002233`. The single result is Orders!A1001. Check the stored text, press Escape and Shift+End to select A1001:H1001, then click **JSON**. Paste into an empty text buffer to verify the identifier and numeric amount `684.11`. On Summary, compare B2 and B3 for saved and missing formula results.
2. Click **accounts.csv** to open the regular text editor. Run **XLSX & CSV Viewer: Open Table Preview** or right-click the file in Explorer and choose **Open Table Preview**. Compare the first account number with the original text.
3. Open **inventory.tsv** and use **Reopen Editor With… → Table Preview** for a full-width preview. Preview reads the saved file. Unsaved changes stay in the text editor. Reload from the toolbar if the file changes outside the editor.

## Check a local build

```sh
npm run typecheck
npm run lint
npm test
npm run integration
EDITOR_BIN=codium npm run integration
npm run package
```

The integration runner uses the installed editor in a fresh profile. On Linux without DISPLAY it requires xvfb-run and xauth. Packaging creates viewer.vsix locally. On Arch Linux with MinGW-w64, run `npm run package:native` for the universal package with Windows clipboard support. The build verifies pinned Node-API headers and compiles with C++20. To try it, use **Extensions: Install from VSIX…** in a disposable profile, then open the demo folder. No publishing credentials are needed.

</details>
