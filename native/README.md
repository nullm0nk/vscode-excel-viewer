# Windows clipboard addon

Run `npm ci --ignore-scripts --allow-remote=root` and `npm run package:native` on Arch Linux with MinGW-w64 GCC. The build uses C++20 and verifies the pinned Node.js headers. See the bundled third-party notices for the linked runtime.

The addon resolves stable Node-API exports through the current Windows executable. It uses the Windows clipboard APIs and the Universal CRT. The universal VSIX loads it only on local Windows x64.

## Verify on Windows

Use a disposable profile and a test desktop. The test replaces the clipboard with synthetic data. Compile the independent reader on Linux.

```sh
x86_64-w64-mingw32-g++ -std=c++20 -O2 -static tests/windows-clipboard-read.cpp -o read.exe
```

On Windows place `read.exe` in a scratch directory and copy `tests/windows-clipboard.cjs` to a `harness` subdirectory. Create `harness/package.json` with a unique local test extension identity and an editor engine of `^1.143.0`. Run from the scratch directory in PowerShell.

```powershell
$profileArgs = @("--user-data-dir=$PWD/profile", "--extensions-dir=$PWD/extensions")
code @profileArgs --install-extension ./viewer.vsix
$env:EXT_QA_LABEL = 'synthetic'
code @profileArgs --wait "--extensionDevelopmentPath=$PWD/harness" "--extensionTestsPath=$PWD/harness/windows-clipboard.cjs"
Get-Content synthetic-native.ok
```

The probe checks Unicode, HTML, two zero DWORDs, rejection of embedded NUL and ordinary-copy metadata. Start with fresh profiles and scratch outputs for additional runs.
