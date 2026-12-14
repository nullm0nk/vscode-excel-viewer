import assert from "node:assert/strict";
import test from "node:test";
import { load } from "../dist/test-model.cjs";
import { transform, session, serialize } from "../dist/test-workflows.cjs";
import { workbook } from "./fixtures.mjs";

const book = await load(workbook(), "XLSX");
const query = { search: "", filter: "", header: true, sort: -1, column: -1, direction: 1 };
const range = { sheet: 0, row: 1, col: 0, height: 1, width: 1 };
const sheet = { revision: 1, sheet: 0 };
const csv = (text) => load(Buffer.from(text), "CSV");

test("find spans the sheet, wraps both ways and distinguishes revision and source coordinates", () => {
  const run = session(book);
  const find = { ...sheet, type: "query", query: { ...query, search: "tOrONto" } };
  const first = run(find);
  assert.equal(first.count, 78);
  assert.deepEqual(first.point, { row: 14, col: 2 });
  const seek = (step) => run({ ...sheet, type: "seek", step });
  assert.equal(seek(1).point.row, 25);
  assert.equal(seek(-1).index, 0);
  assert.equal(seek(-1).index, 77);
  assert.equal(seek(1).index, 0);
  const result = run({ ...find, revision: 2, query: { ...query, search: "00002233" } });
  assert.deepEqual(result.point, { row: 1000, col: 0 });
  assert.equal(result.count, 1);
  assert.equal(run({ ...sheet, type: "inspect", point: first.point }), undefined);
  const out = run({
    ...sheet,
    type: "copy",
    area: { ...range, row: 1000, width: 8 },
    revision: 2,
    format: "json",
    display: false,
  });
  assert.deepEqual(JSON.parse(out.text).rows[0], [
    "00002233",
    "Delta Print",
    "Toronto",
    "2026-12-01",
    "Shipped",
    13,
    684.11,
    "Standard",
  ]);
});
test("sorted filtered view keeps source addresses, headers and copy order; reset restores originals", () => {
  const run = session(book);
  const q = { ...query, filter: "toronto", column: 2, sort: 6, direction: -1, search: "00002037" };
  const result = run({ ...sheet, type: "query", query: q });
  assert.equal(result.total, 79);
  assert.equal(result.count, 1);
  const point = { row: 1, col: 6 };
  const cell = run({ ...sheet, type: "inspect", point }).cell;
  assert.equal(cell.address, "G805");
  assert.equal(cell.display, "$1,331.67");
  assert.equal(cell.stored, "1331.67");
  const area = { ...range, height: 2 };
  assert.deepEqual(run({ ...sheet, type: "page", area }).sourceRows, [804, 428]);
  const copied = run({ ...sheet, type: "copy", area, format: "tsv", display: false });
  assert.equal(copied.text, "00002037\n00001661");
  assert.equal(
    run({ ...sheet, type: "copy", area: { ...range, col: 6 }, format: "tsv", display: true }).text,
    "$1,331.67",
  );
  assert.equal(run({ ...sheet, type: "query", query: { ...q, search: "00001234" } }).count, 0);
  run({ ...sheet, type: "query", query });
  assert.equal(run({ ...sheet, type: "inspect", point }).cell.address, "G2");
});
test("formula and cached state, no evaluation or implicit missing zero", () => {
  const view = transform(book, 2, query);
  const area = { ...range, col: 1, height: 2, sheet: 2 };
  assert.deepEqual(JSON.parse(serialize(book, view, area, "json", false).text).rows, [
    [{ formula: "COUNTA(Orders!A2:A1251)", cached: 1250 }],
    [{ formula: "1+1", missingCache: true }],
  ]);
  assert.equal(serialize(book, view, area, "tsv", false).text, "1250\n");
});
test("CSV JSON is ordered, exact and separates empty, absent, duplicate and unnamed fields", async () => {
  const data = await csv(
    'id,Note,Note,,label\n00001234,9223372036854775807, spaced ,,1E10\n0,"a\tb",x',
  );
  const view = transform(data, 0, query);
  const area = { ...range, width: 5, height: 2 };
  const copied = JSON.parse(serialize(data, view, area, "json", false).text);
  assert.deepEqual(copied, {
    headers: ["id", "Note", "Note", "", "label"],
    rows: [
      ["00001234", "9223372036854775807", " spaced ", "", "1E10"],
      ["0", "a\tb", "x", null, null],
    ],
  });
  assert.equal(
    serialize(data, view, area, "tsv", false).text,
    '00001234\t9223372036854775807\t spaced \t\t1E10\n0\t"a\tb"\tx\t\t',
  );
});
test("manual and automatic separators, stable equal keys, headerless data and formula-like text warning", async () => {
  const bytes = Buffer.from("x|a\nx|b\ny|=1+2");
  const data = await load(bytes, "CSV");
  assert.equal(data.delimiter, "|");
  assert.equal((await load(bytes, "CSV", ",")).sheets[0].cols, 1);
  const view = transform(data, 0, { ...query, sort: 0, header: false, direction: -1 });
  assert.deepEqual(view.order, [2, 0, 1]);
  const a = { ...range, row: 0, col: 1 };
  assert.deepEqual(serialize(data, view, a, "tsv", false), { text: "=1+2", warn: true });
  assert.deepEqual(JSON.parse(serialize(data, view, a, "json", false).text), {
    headers: null,
    rows: [["=1+2"]],
  });
});
test("search uses complete unclipped values, copy bounds reject instead of dropping fields", async () => {
  const data = await csv(`id\n${"z".repeat(8000)}END`);
  const view = transform(data, 0, { ...query, search: "end" });
  assert.equal(view.hits.length, 1);
  assert.equal(serialize(data, view, range, "tsv", false).text.length, 8003);
  assert.throws(() => serialize(data, view, { ...range, row: 4 }, "tsv", false));
  const large = await csv("1234567890\n".repeat(50002));
  assert.throws(
    () => serialize(large, transform(large, 0, query), { ...range, height: 50001 }, "json", false),
    /50,000/,
  );
});

test("host and worker reject invalid view requests", async () => {
  const { validAction } = await import("../dist/test-protocol.cjs");
  const sheets = [{ rows: 2, cols: 1 }];
  const good = { ...sheet, type: "copy", area: range, format: "json", display: false };
  assert.ok(validAction(good, sheets));
  for (const action of [
    { ...good, area: { ...range, row: 2 } },
    { ...good, area: { ...range, sheet: 1 } },
    { ...good, format: "file" },
    { ...good, revision: NaN },
    { ...sheet, type: "query", query: { ...query, search: "a".repeat(257) } },
    { ...sheet, type: "inspect", point: { row: 1, col: -1 } },
    { ...sheet, type: "seek", step: 2 },
  ])
    assert.equal(validAction(action, sheets), false);
});

test("formatted copy escapes cells and measures CF_HTML offsets in UTF-8 bytes", async () => {
  const input = await csv('Note,Note,\n"Montréal\n😀"," <script> & ",=1+1');
  const view = transform(input, 0, query);
  const output = serialize(input, view, { ...range, row: 0, width: 3, height: 2 }, "table", true);
  assert.equal(output.warn, true);
  assert.equal(output.text, 'Note\tNote\t\n"Montréal\n😀"\t <script> & \t=1+1');
  const html = Buffer.from(output.html);
  const offset = (key) => Number(html.toString().match(new RegExp(`${key}:(\\d+)`))[1]);
  assert.equal(offset("EndHTML"), html.length);
  assert.equal(
    html.subarray(offset("StartHTML"), offset("StartFragment")).toString(),
    "<html><body><!--StartFragment-->",
  );
  const fragment = html.subarray(offset("StartFragment"), offset("EndFragment")).toString();
  assert.match(fragment, /Montréal<br>😀/);
  assert.match(fragment, / &lt;script&gt; &amp; /);
  assert.equal((fragment.match(/<th /g) || []).length, 3);
});
