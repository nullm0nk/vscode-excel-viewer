# Security

Use the current release in a local desktop window. The viewer supports Restricted Mode and never runs workspace commands or loads workspace dependencies. Keep the editor and extension up to date. A workbook can contain misleading labels or stale saved results. The viewer never calculates formulas. Treat text pasted into spreadsheets as potentially executable. Prefer JSON for inspection in code. TSV warnings cover common formula prefixes and cannot guarantee safe pasting in every program.

The viewer uses read-only file handles, bounded ZIP reads, worker limits and local scripts under a restrictive content security policy. Resource limits reduce risk but cannot guarantee a fixed memory footprint. Unsupported or malformed files may fail. Never enable workspace trust just to inspect an unknown project.

## Reporting a concern

Use [GitHub private reporting](https://github.com/nullm0nk/vscode-excel-viewer/security/advisories/new) if enabled. If unavailable, open an issue requesting a private contact without technical details. Include editor, OS and extension versions in the private report. Use a minimal synthetic example. Never attach confidential files, tokens or live data.
