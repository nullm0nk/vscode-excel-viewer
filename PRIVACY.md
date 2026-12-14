# Privacy

The viewer reads a saved file locally and watches it for changes. Parsing runs in a local worker. The grid receives the data needed to display and inspect cells. The viewer has no account, analytics, telemetry, remote service or automatic upload. It does not save changes to the source. It does not calculate formulas, run macros or fetch links.

Your explicit copy actions write selected data to the system clipboard. Clipboard managers, synchronization and other applications can retain it. The editor, operating system, storage provider and other extensions have their own policies. Hidden rows and columns may appear in a preview. Avoid sharing screenshots or copies of sensitive data.

For help, use the [issue tracker](https://github.com/nullm0nk/vscode-excel-viewer/issues) with synthetic examples only.


On local Windows x64, **Private Copy** sets Windows clipboard-history and cloud-sync exclusion flags for each explicit copy. The current clipboard remains accessible to other applications. Pasting can create copies in destination apps. A failure to apply these controls stops the private operation without ordinary clipboard fallback. This feature leaves Windows settings as configured.
