const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
exports.run = async () => {
  const ext = require("vscode").extensions.getExtension("nullm0nk.xlsx-csv-viewer");
  const addon = require(path.join(ext.extensionPath, "dist", "native", "clipboard.node"));
  const root = path.dirname(__dirname);
  const dump = (name) => {
    const p = path.join(root, name);
    cp.execFileSync(path.join(root, "read.exe"), [p]);
    return p;
  };
  const text = "Note\tNote\t\nMontréal 😀\t  <script>  \t";
  for (let i = 0; i < 20; i++) assert.equal(addon(text, "<html>Montréal 😀</html>", true), 0);
  const p = dump(`${process.env.EXT_QA_LABEL}-private`);
  assert.equal(fs.readFileSync(`${p}.text`).toString("utf16le").replace(/\0+$/, ""), text);
  for (const format of ["history", "cloud"])
    assert.equal(fs.readFileSync(`${p}.${format}`).readUInt32LE(), 0);
  assert.match(fs.readFileSync(`${p}.html`, "utf8"), /Montréal 😀/);
  assert.equal(addon("bad\0input", "", true), 2);
  assert.equal(addon("normal", "", false), 0);
  assert.equal(fs.existsSync(`${dump(`${process.env.EXT_QA_LABEL}-normal`)}.history`), false);
  fs.writeFileSync(
    path.join(root, `${process.env.EXT_QA_LABEL}-native.ok`),
    "20 copies, Unicode + HTML + two DWORD zeros, NUL rejected, ordinary metadata absent",
  );
};
