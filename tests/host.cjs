const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const v = require("vscode");
const run = v.commands.executeCommand;
const tab = () => v.window.tabGroups.activeTabGroup.activeTab?.input;
async function matches(predicate, label) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await wait(100);
  }
  assert.fail(`Timed out waiting for ${label}`);
}
exports.run = async () => {
  const ext = v.extensions.getExtension("nullm0nk.xlsx-csv-viewer");
  const results = [];
  assert.ok(ext);
  assert.equal(ext.isActive, false);
  for (const name of ["orders.xlsx", "accounts.csv", "inventory.tsv"]) {
    const uri = v.Uri.joinPath(v.workspace.workspaceFolders[0].uri, name);
    const hash = async () =>
      createHash("sha256")
        .update(await v.workspace.fs.readFile(uri))
        .digest("hex");
    const original = await hash();
    await run("vscode.open", uri);
    if (name.endsWith("xlsx")) {
      await matches(
        () => tab()?.viewType === "xlsxCsv.workbook" && ext.isActive,
        "automatic XLSX preview",
      );
    } else {
      await matches(() => tab() instanceof v.TabInputText, "normal text editor");
      await run("xlsxCsv.preview", uri);
      await matches(() => tab()?.viewType === "xlsxCsv.table", "optional table preview");
      assert.ok(
        v.window.visibleTextEditors.some((e) => e.document.uri.toString() === uri.toString()),
      );
    }
    await wait(1000);
    assert.equal(tab().uri.toString(), uri.toString());
    await run("workbench.action.closeAllEditors");
    await matches(() => !tab(), "preview disposal");
    assert.equal(await hash(), original);
    results.push(["PASS", v.version, name, original].join(" "));
  }
  require("node:fs").writeFileSync(
    require("node:path").join(v.workspace.workspaceFolders[0].uri.fsPath, "..", "results"),
    results.join("\n"),
  );
};
