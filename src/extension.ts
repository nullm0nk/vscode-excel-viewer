import { randomBytes } from "node:crypto";
import { dirname, extname, join } from "node:path";
import { Worker } from "node:worker_threads";
import * as vscode from "vscode";
import { type Message, type Sheet, validAction } from "./protocol";

const workers = new Set<Worker>();
const table = "xlsxCsv.table";

function html(web: vscode.Webview, root: vscode.Uri, delimited: boolean, native: boolean) {
  const nonce = randomBytes(18).toString("base64");
  const local = (file: string) => web.asWebviewUri(vscode.Uri.joinPath(root, file));
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<link rel="stylesheet" href="${local("view.css")}">
<title>Spreadsheet preview</title></head>
<body>
<header>
<svg viewBox="0 0 20 20" aria-hidden="true" class="mark"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M2 8h16M2 12.5h16M8 8v9"/></svg>
<strong id="name">Spreadsheet</strong><span id="format"></span>
<span class="spacer"></span>
<div id="find">
<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5 5"/></svg>
<input id="search" type="search" placeholder="Find in sheet" aria-label="Find in sheet" maxlength="256" spellcheck="false">
<span id="count" role="status"></span>
<button id="prev" title="Previous match (Shift+Enter)" aria-label="Previous match"><svg viewBox="0 0 20 20"><path d="M5 12l5-5 5 5"/></svg></button>
<button id="next" title="Next match (Enter)" aria-label="Next match"><svg viewBox="0 0 20 20"><path d="M5 8l5 5 5-5"/></svg></button>
</div>
<button id="filterButton" aria-expanded="false" aria-controls="options" title="Filter, sort and table settings"><svg viewBox="0 0 20 20"><path d="M2 4h16l-6.5 7v5l-3 1v-6Z"/></svg>Filter</button>
<button id="reset" title="Clear search, sort and filter" hidden>Reset</button>
<div id="copies"><button id="tsv" title="Copy selection as TSV (Ctrl/Cmd+C)">Copy TSV</button><button id="json" title="Copy selection as JSON">JSON</button>${native ? '<button id="table" title="Copy formatted table">Copy Table</button><label title="Exclude from Windows clipboard history and cloud sync"><input type="checkbox" id="privateCopy">Private Copy</label>' : ""}</div>
<button id="reload" aria-label="Reload saved file" title="Reload saved file"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 8a6.5 6.5 0 1 0 0 5M16 3v5h-5"/></svg></button>
</header>
<div id="options" hidden>
<select id="field" aria-label="Filter column"></select>
<input id="filter" placeholder="Contains…" aria-label="Filter rows containing" maxlength="256">
<label>Sort <select id="sort" aria-label="Sort column"></select></label>
<button id="direction" title="Reverse sort direction">Ascending</button>
<label><input id="header" type="checkbox" checked> Row 1 headers</label>
<label id="separator" ${delimited ? "" : "hidden"}>Delimiter <input id="delimiter" maxlength="1" placeholder="Auto" aria-label="Delimiter" title="One character, blank for automatic. Use Tab preset for tabs."><button id="tabDelimiter">Tab</button></label>
</div>
<div id="info">
<button id="address" aria-expanded="false" title="Expand cell details">—</button>
<div id="detailLine">Select a cell to inspect its value</div>
<span id="dirty" hidden>Unsaved changes excluded</span>
<label id="modeLabel" hidden>Copy <select id="mode" aria-label="Copy values"><option value="raw">Stored</option><option value="shown">Displayed</option></select></label>
</div>
<div id="inspector" hidden tabindex="0"></div>
<main>
<div id="grid" role="grid" aria-readonly="true" aria-label="Spreadsheet" tabindex="0" hidden>
<div id="surface"><div id="columns" role="row"></div><div id="rows" role="rowgroup"></div></div>
</div>
<section id="notice" role="status"><strong id="heading">Loading spreadsheet…</strong><span id="detail"></span><button id="action" hidden></button></section>
</main>
<footer><nav id="tabs" aria-label="Worksheets"></nav><span id="feedback" role="status"></span><span class="lock">Read-only</span><span id="stats"></span></footer>
<script nonce="${nonce}" src="${local("view.js")}"></script></body></html>`;
}

type NativeCopy = (text: string, html: string, privateCopy: boolean) => number;
let nativeCopy: NativeCopy | undefined;
let nativeChecked = false;
function windowsClipboard(root: vscode.Uri) {
  if (!nativeChecked) {
    nativeChecked = true;
    if (process.platform === "win32" && process.arch === "x64" && !vscode.env.remoteName) {
      try {
        const addon: unknown = require(join(root.fsPath, "native", "clipboard.node"));
        if (typeof addon === "function") nativeCopy = addon as NativeCopy;
      } catch {
        // Portable copying remains available.
      }
    }
  }
  return nativeCopy;
}

function attach(uri: vscode.Uri, panel: vscode.WebviewPanel, root: vscode.Uri) {
  const web = panel.webview;
  web.options = { enableScripts: true, localResourceRoots: [root] };
  let worker: Worker | undefined;
  let deadline: NodeJS.Timeout | undefined;
  let delay: NodeJS.Timeout | undefined;
  let ready = false;
  let version = 0;
  let revision = 0;
  let delimiter: string | undefined;
  let copying = false;
  async function copy(task: Worker, reply: Extract<Message, { type: "clipboard" }>) {
    if (copying || !panel.visible || reply.revision !== revision) return;
    copying = true;
    try {
      if (reply.warn) {
        const choice = await vscode.window.showWarningMessage(
          "Some text could run as a formula when pasted into a spreadsheet. Copy exact text anyway?",
          { modal: true },
          "Copy exactly",
        );
        if (choice !== "Copy exactly") return;
      }
      if (worker !== task || !panel.visible || reply.revision !== revision) return;
      if (reply.privateCopy || reply.format === "table") {
        const native = windowsClipboard(root);
        if (!native || (reply.format === "table" && !reply.html))
          throw new Error("Native copy unavailable");
        let status = 1;
        for (let attempt = 0; attempt < 4 && status === 1; attempt++) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, 30));
          if (worker !== task || !panel.visible || reply.revision !== revision) return;
          status = native(reply.text, reply.html ?? "", reply.privateCopy === true);
        }
        if (status !== 0) throw new Error("Native clipboard rejected copy");
      } else {
        await vscode.env.clipboard.writeText(reply.text);
      }
      if (task === worker)
        send({
          type: "feedback",
          message: `Copied ${reply.format === "table" ? "table" : reply.format.toUpperCase()}${reply.privateCopy ? " privately" : ""}`,
        });
    } catch {
      if (task === worker)
        send({
          type: "feedback",
          message: reply.privateCopy
            ? "Private Copy failed. No ordinary copy attempted."
            : "Could not access clipboard.",
        });
    } finally {
      copying = false;
    }
  }
  let sheets: Sheet[] = [];
  const send = (event: Message | { type: "dirty"; dirty: boolean }) =>
    void web.postMessage({ ...event, version });
  function stop() {
    clearTimeout(deadline);
    clearTimeout(delay);
    sheets = [];
    revision = 0;
    const previous = worker;
    worker = undefined;
    if (previous) {
      workers.delete(previous);
      void previous.terminate();
    }
  }
  function fail(message: string) {
    stop();
    send({ type: "error", message });
  }
  const same = (file: vscode.Uri) => file.toString() === uri.toString();
  function dirty() {
    send({
      type: "dirty",
      dirty: vscode.workspace.textDocuments.some((d) => same(d.uri) && d.isDirty),
    });
  }
  function reload() {
    stop();
    if (!ready || !panel.visible) return;
    version++;
    send({ type: "loading" });
    dirty();
    if (workers.size >= 3)
      return fail(
        "Close another spreadsheet preview and retry. Up to three can be visible at once.",
      );
    try {
      const task = new Worker(join(root.fsPath, "worker.js"), {
        workerData: { path: uri.fsPath, delimiter },
        resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
      });
      worker = task;
      workers.add(task);
      deadline = setTimeout(() => fail("Loading exceeded 15 seconds. Try a smaller file."), 15000);
      task.on("message", (message: Message) => {
        if (task !== worker) return;
        if (message.type === "error") return fail(message.message);
        if (message.type === "book") {
          clearTimeout(deadline);
          sheets = message.sheets;
        }
        if (message.type === "clipboard") {
          void copy(task, message);
          return;
        }
        send(message);
      });
      task.on("error", () => {
        if (task === worker) fail("Preview stopped. The file may exceed the memory limit.");
      });
      task.on("exit", () => {
        workers.delete(task);
        if (task === worker) fail("Preview stopped unexpectedly. Reload to try again.");
      });
    } catch {
      fail("Could not start the spreadsheet reader. Reload to try again.");
    }
  }
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(dirname(uri.fsPath), "*"),
  );
  function changed(file: vscode.Uri) {
    if (!same(file)) return;
    clearTimeout(delay);
    delay = setTimeout(reload, 300);
  }
  const handles = [
    watcher,
    watcher.onDidChange(changed),
    watcher.onDidCreate(changed),
    watcher.onDidDelete(changed),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (same(document.uri)) dirty();
    }),
    vscode.workspace.onDidCloseTextDocument((d) => {
      if (same(d.uri)) dirty();
    }),
    panel.onDidChangeViewState(() => {
      if (!panel.visible) {
        ready = false;
        stop();
      }
    }),
    web.onDidReceiveMessage((message) => {
      if (!message || typeof message !== "object") return;
      if (message.type === "ready" && !ready && panel.visible) {
        ready = true;
        reload();
        return;
      }
      if (!ready || message.version !== version) return;
      if (message.type === "cancel" && !sheets.length) return fail("Loading cancelled.");
      if (message.type === "delimiter" && /\.(csv|tsv)$/i.test(uri.path)) {
        if (
          typeof message.value !== "string" ||
          message.value.length > 1 ||
          /["\r\n\0]/.test(message.value)
        )
          return;
        delimiter = message.value || undefined;
        reload();
        return;
      }
      if (message.type === "reload") {
        clearTimeout(delay);
        delay = setTimeout(reload, 120);
      }
      if (!validAction(message, sheets)) return;
      if (message.type === "query") revision = message.revision;
      if (message.revision === revision) worker?.postMessage(message);
    }),
  ];
  panel.onDidDispose(() => {
    stop();
    for (const item of handles) item.dispose();
  });
  web.html = html(web, root, /\.(csv|tsv)$/i.test(uri.path), !!windowsClipboard(root));
}

export function activate(context: vscode.ExtensionContext) {
  const root = vscode.Uri.joinPath(context.extensionUri, "dist");
  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument(uri) {
      if (
        uri.scheme !== "file" ||
        uri.authority ||
        uri.fsPath.startsWith("\\\\") ||
        vscode.env.remoteName
      )
        throw new Error("Open a local spreadsheet in a desktop window to preview it.");
      return { uri, dispose() {} };
    },
    resolveCustomEditor(document, panel) {
      attach(document.uri, panel, root);
    },
  };
  for (const id of ["xlsxCsv.workbook", table]) {
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(id, provider, {
        supportsMultipleEditorsPerDocument: true,
      }),
    );
  }
  context.subscriptions.push(
    vscode.commands.registerCommand("xlsxCsv.preview", (resource?: vscode.Uri) => {
      const uri =
        resource instanceof vscode.Uri ? resource : vscode.window.activeTextEditor?.document.uri;
      if (!uri || ![".csv", ".tsv"].includes(extname(uri.path).toLowerCase())) {
        return vscode.window.showInformationMessage("Choose a CSV or TSV file to preview.");
      }
      return vscode.commands.executeCommand("vscode.openWith", uri, table, {
        preview: false,
        viewColumn: vscode.ViewColumn.Beside,
      });
    }),
  );
}
export function deactivate() {
  for (const worker of workers) void worker.terminate();
  workers.clear();
}
