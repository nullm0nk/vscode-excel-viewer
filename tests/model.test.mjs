import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import XLSX from "xlsx";
import { load, page } from "../dist/test-model.cjs";
import { workbook, fixtures } from "./fixtures.mjs";

const input = workbook();
function changePart(path, fn) {
  const zip = XLSX.CFB.read(input, { type: "buffer" });
  const file = XLSX.CFB.find(zip, path);
  const original = file.content.toString();
  file.content = Buffer.from(fn(original));
  assert.notEqual(original, file.content.toString());
  file.size = file.content.length;
  return XLSX.CFB.write(zip, { type: "buffer", fileType: "zip", compression: true });
}
const csv = (s) => load(Buffer.from(s), "CSV");
const area = { sheet: 0, row: 0, col: 0, height: 1, width: 1 };
test("UTF-8 BOM, CRLF, duplicates, empty trailing field, quotes and exact strings", async () => {
  const data =
    '\ufeffid,id,,note,tag,extra,last\r\n00001234,9223372036854775807,1E10,"a, ""b""\r\nc",NULL, spaced ,\r\n01/02/2026';
  const book = await csv(data);
  const s = book.sheets[0];
  assert.equal(s.ragged, true);
  assert.deepEqual([s.rows, s.cols], [3, 7]);
  const text = (row) => page(book, { ...area, row, width: 7 })[0].map((c) => c?.text);
  assert.deepEqual(text(0), ["id", "id", "", "note", "tag", "extra", "last"]);
  assert.deepEqual(text(1), [
    "00001234",
    "9223372036854775807",
    "1E10",
    'a, "b"\r\nc',
    "NULL",
    " spaced ",
    "",
  ]);
  assert.equal(s.cell(2, 0).value, "01/02/2026");
  assert.equal(s.cell(2, 1), undefined);
});
test("TSV, Unicode, empty records and inert text", async () => {
  const s = (await load(Buffer.from("café\t東京\n\n=1+2\t<b>hello</b>\n"), "TSV")).sheets[0];
  assert.equal(s.cell(0, 1).value, "東京");
  assert.equal(s.cell(1, 0).value, "");
  assert.equal(s.cell(2, 0).kind, "text");
  assert.equal(s.cell(2, 1).value, "<b>hello</b>");
  assert.equal((await csv("")).sheets[0].rows, 0);
});
test("invalid UTF-8, malformed quotes, unsupported formats and budgets reject", async () => {
  await assert.rejects(load(Buffer.from([0xff]), "CSV"), /UTF-8/);
  await assert.rejects(csv('a,"bad'), /Quote|quote/);
  await assert.rejects(load(input, "XLSM"), /Choose/);
  await assert.rejects(csv(",".repeat(1024)), /columns/);
  await assert.rejects(csv("x".repeat(270000)));
  await assert.rejects(load(Buffer.alloc(12 * 1024 * 1024 + 1), "XLSX"), /12 MiB/);
  await assert.rejects(load(input.subarray(0, 100), "XLSX"));
});
test("sheet order, stable coordinates, typed currency, cached and uncached formulas", async () => {
  const b = await load(input, "XLSX");
  assert.deepEqual(
    b.sheets.map((s) => s.name),
    ["Orders", "Customers", "Summary", "Empty"],
  );
  const [orders, customers, summary, empty] = b.sheets;
  assert.equal(orders.cell(1, 0).value, "00001234");
  assert.equal(customers.cell(1, 2).value, "9223372036854775807");
  assert.equal(orders.cell(1, 6).value, 125.5);
  assert.equal(orders.cell(1, 6).display, "$125.50");
  assert.equal(summary.cell(1, 1).formula, "COUNTA(Orders!A2:A1251)");
  assert.equal(summary.cell(1, 1).value, 1250);
  assert.equal(summary.cell(2, 1).formula, "1+1");
  assert.equal(summary.cell(2, 1).kind, "missing");
  assert.equal(empty.rows, 0);
});
test("untyped formula with no stored value never becomes zero", async () => {
  const b = changePart("sheet3.xml", (xml) => xml.replace('<c r="B3" t="e">', '<c r="B3">'));
  const cell = (await load(b, "XLSX")).sheets[2].cell(2, 1);
  assert.equal(cell.value, undefined);
  assert.equal(cell.display, "No cached value");
});
test("empty, absent, error, boolean, zero result and long numeric source", async () => {
  const b = changePart("sheet3.xml", (xml) =>
    xml.replace(
      "</sheetData>",
      '<row r="5"><c r="A5"/><c r="C5" t="e"><v>#DIV/0!</v></c><c r="D5" t="b"><v>1</v></c><c r="E5"><f>2-2</f><v>0</v></c><c r="F5"><v>9223372036854775807</v></c></row></sheetData>',
    ),
  );
  const { cell } = (await load(b, "XLSX")).sheets[2];
  assert.equal(cell(4, 0).kind, "blank");
  assert.equal(cell(4, 1), undefined);
  assert.equal(cell(4, 2).display, "#DIV/0!");
  assert.equal(cell(4, 3).value, true);
  assert.equal(cell(4, 4).value, 0);
  assert.equal(cell(4, 5).display, "9223372036854775807");
});
test("hidden sheets excluded, untrusted dimensions ignored, actual over-limit cells rejected", async () => {
  const hidden = changePart("workbook.xml", (xml) =>
    xml.replace('name="Customers"', 'name="Customers" state="hidden"'),
  );
  const b = await load(hidden, "XLSX");
  assert.equal(b.hidden, 1);
  assert.equal(b.sheets[1].name, "Summary");
  const inflated = changePart("sheet1.xml", (xml) => xml.replace("A1:H1251", "A1:XFD1048576"));
  assert.equal((await load(inflated, "XLSX")).sheets[0].rows, 1251);
  const big = changePart("sheet1.xml", (xml) => xml.replace('r="A2"', 'r="A100001"'));
  await assert.rejects(load(big, "XLSX"), /100,000/);
});
test("bounded page requests, long display clipping never changes the stored text", async () => {
  const b = await csv("a".repeat(3000));
  for (const invalid of [
    { sheet: -1 },
    { sheet: 1 },
    { col: 1 },
    { row: 1 },
    { height: 0 },
    { height: 193 },
    { width: Infinity },
    { row: 0.5 },
    { row: "0" },
  ]) {
    assert.equal(page(b, { ...area, ...invalid }), undefined);
  }
  assert.match(page(b, area)[0][0].text, /preview clipped/);
  assert.equal(b.sheets[0].cell(0, 0).value.length, 3000);
});
test("built worker pages all formats, terminates, leaves SHA-256 unchanged", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "table-preview-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  fixtures(dir);
  for (const file of ["orders.xlsx", "accounts.csv", "inventory.tsv"]) {
    const path = join(dir, file);
    const hash = async () =>
      createHash("sha256")
        .update(await readFile(path))
        .digest("hex");
    const before = await hash();
    const worker = new Worker(new URL("../dist/worker.js", import.meta.url), {
      workerData: { path },
    });
    try {
      const [message] = await once(worker, "message");
      assert.equal(message.type, "book");
      worker.postMessage({
        type: "query",
        revision: 1,
        sheet: 0,
        query: { search: "", filter: "", column: -1, sort: -1, direction: 1, header: true },
      });
      await once(worker, "message");
      worker.postMessage({
        type: "page",
        revision: 1,
        sheet: 0,
        area: { ...area, row: message.sheets[0].rows - 1, width: 5 },
      });
      const [last] = await once(worker, "message");
      assert.equal(last.cells[0].length, 5);
      if (file === "accounts.csv") assert.equal(last.cells[0][4].text, "SEARCH_TARGET_FAR_ROW");
    } finally {
      await worker.terminate();
    }
    assert.equal(await hash(), before);
    t.diagnostic(`${file} ${before}`);
  }
});
test("worker errors do not echo paths or input", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "preview-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "sensitive.csv");
  await writeFile(path, '"sensitive');
  const w = new Worker(new URL("../dist/worker.js", import.meta.url), { workerData: { path } });
  const [error] = await once(w, "message");
  assert.equal(error.type, "error");
  assert.doesNotMatch(error.message, /sensitive/);
  await once(w, "exit");
});

test("archive entry and expanded size checks run before decompression", async () => {
  const zip = XLSX.CFB.utils.cfb_new();
  for (let n = 0; n < 513; n++) XLSX.CFB.utils.cfb_add(zip, `file${n}`, Buffer.from("x"));
  const bytes = XLSX.CFB.write(zip, { type: "buffer", fileType: "zip" });
  await assert.rejects(load(bytes, "XLSX"), /512 archive entry/);
  const large = Buffer.from(input);
  const directory = large.indexOf(Buffer.from("PK\x01\x02"));
  assert.ok(directory >= 0);
  large.writeUInt32LE(33 * 1024 * 1024, directory + 24);
  await assert.rejects(load(large, "XLSX"), /32 MiB/);
});
test("macro content rejected and part integrity checked", async () => {
  const zip = XLSX.CFB.read(input, { type: "buffer" });
  XLSX.CFB.utils.cfb_add(zip, "xl/vbaProject.bin", Buffer.from("inert label"));
  await assert.rejects(
    load(XLSX.CFB.write(zip, { type: "buffer", fileType: "zip" }), "XLSX"),
    /Macro/,
  );
  const damaged = Buffer.from(input);
  const directory = damaged.indexOf(Buffer.from("PK\x01\x02"));
  damaged[directory + 16] ^= 1;
  await assert.rejects(load(damaged, "XLSX"), /supported XLSX/);
});
test("actual file size checked before worker preview and loading can be terminated", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "budget-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "large.csv");
  await writeFile(path, Buffer.alloc(12 * 1024 * 1024 + 1));
  const start = () =>
    new Worker(new URL("../dist/worker.js", import.meta.url), { workerData: { path } });
  const w = start();
  const [error] = await once(w, "message");
  assert.match(error.message, /12 MiB/);
  await once(w, "exit");
  const next = start();
  let messaged = false;
  next.on("message", () => {
    messaged = true;
  });
  await next.terminate();
  assert.equal(messaged, false);
});
test("last permitted column is addressable and the next row is rejected", async () => {
  const book = await csv(`${",".repeat(1023)}末`);
  assert.equal(page(book, { ...area, col: 1023 })[0][0].text, "末");
  await assert.rejects(csv("x\n".repeat(100001)), /100,000 rows/);
});

test("date system affects display without changing the stored number", async () => {
  for (const date1904 of [false, true]) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.aoa_to_sheet([[{ t: "n", v: 1, z: "yyyy-mm-dd" }]]),
      "Dates",
    );
    book.Workbook = { WBProps: { date1904 } };
    const model = await load(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), "XLSX");
    const cell = model.sheets[0].cell(0, 0);
    assert.equal(cell.value, 1);
    assert.equal(cell.display, date1904 ? "1904-01-02" : "1900-01-01");
  }
});

test("encrypted container signature gives a clear error", async () => {
  await assert.rejects(load(Buffer.from("d0cf11e0a1b11ae1", "hex"), "XLSX"), /Encrypted or legacy/);
});
