import { crc32 } from "node:zlib";
import { posix } from "node:path";
import { fromBufferPromise } from "yauzl";
import { parser } from "sax";
import { utils } from "xlsx";
import { check, dimensions } from "./limits";

interface Part {
  name: string;
  type: 2;
  content: Buffer;
}
const invalid =
  "This file is not a supported XLSX workbook. Check its format or export a new .xlsx copy.";
const expandedLimit = 32 * 1024 * 1024;

// Feed SheetJS the already checked, decompressed parts. No extraction to disk.
export async function unpack(data: Buffer) {
  check(
    data[0] !== 0xd0 || data.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1",
    "Encrypted or legacy workbooks cannot be previewed. Use an unencrypted .xlsx copy.",
  );
  check(data.length >= 4 && data.readUInt16LE(0) === 0x4b50, invalid);
  const zip = await fromBufferPromise(data, { strictFileNames: true });
  const files: Record<string, Part> = Object.create(null);
  const seen = new Set<string>();
  let remaining = expandedLimit;
  try {
    check(zip.entryCount <= 512, "Workbook exceeds the 512 archive entry limit.");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      check(!seen.has(name.toLowerCase()) && name.length <= 512 && !entry.isEncrypted(), invalid);
      seen.add(name.toLowerCase());
      check(
        entry.uncompressedSize <= remaining,
        "Workbook expands beyond the 32 MiB preview limit.",
      );
      check(
        !/vbaProject\.bin$|^xl\/(macrosheets|dialogsheets|embeddings)\//i.test(name),
        "Macro or embedded workbook content is unsupported. Export a plain .xlsx copy.",
      );
      if (name.endsWith("/")) continue;
      const stream = await zip.openReadStreamPromise(entry);
      const content = Buffer.alloc(entry.uncompressedSize);
      let offset = 0;
      for await (const chunk of stream) {
        check(offset + chunk.length <= content.length, invalid);
        offset += chunk.copy(content, offset);
      }
      check(offset === content.length && crc32(content) === entry.crc32, invalid);
      remaining -= offset;
      files[name] = { name, type: 2, content };
    }
  } finally {
    zip.close();
  }
  check(
    files["xl/workbook.xml"] &&
      files["xl/_rels/workbook.xml.rels"] &&
      files["[Content_Types].xml"]?.content.includes("spreadsheetml.sheet.main+xml") &&
      !files["META-INF/manifest.xml"] &&
      !files["Index/Document.iwa"] &&
      !files["objectdata.xml"],
    invalid,
  );
  return files;
}

// Preserve OOXML facts that can disappear during conversion to JS numbers.
// In particular SheetJS can supply 0 for an untyped formula without a cache.
interface Facts {
  rows: number;
  cols: number;
  missing: Set<string>;
  numbers: Map<string, string>;
}
export function inspect(files: Record<string, Part>) {
  const paths = new Map<string, string>();
  const sheets = new Map<string, Facts>();
  let count = 0;
  for (const { name, content } of Object.values(files)) {
    const rels = name === "xl/_rels/workbook.xml.rels";
    if (!rels && !/^xl\/worksheets\/[^/]+\.xml$/.test(name)) continue;
    const facts: Facts = { rows: 0, cols: 0, missing: new Set(), numbers: new Map() };
    const xml = parser(true);
    let address = "",
      type = "",
      formula = false,
      value: string | undefined,
      reading = false;
    const addresses = new Set<string>();
    xml.ondoctype = () => check(false, invalid);
    xml.onopentag = (tag) => {
      const key = tag.name.split(":").pop();
      const attrs = tag.attributes as Record<string, string>;
      if (rels) {
        if (key === "Relationship" && attrs.Type?.endsWith("/worksheet")) {
          check(attrs.Target && attrs.Id && !attrs.TargetMode?.includes("External"), invalid);
          paths.set(attrs.Id, posix.resolve("/xl", attrs.Target).slice(1));
        }
        return;
      }
      if (key === "c") {
        address = attrs.r;
        check(/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(address) && !addresses.has(address), invalid);
        addresses.add(address);
        check(++count <= 250000, "Workbook exceeds the 250,000 stored cell limit.");
        const { r, c } = utils.decode_cell(address);
        dimensions(r + 1, c + 1);
        facts.rows = Math.max(facts.rows, r + 1);
        facts.cols = Math.max(facts.cols, c + 1);
        type = attrs.t || "n";
        formula = false;
        value = undefined;
      }
      if (key === "f") formula = true;
      if (key === "v") {
        reading = true;
        value = "";
      }
    };
    xml.ontext = (text) => {
      if (reading) value += text;
    };
    xml.onclosetag = (tag) => {
      const key = tag.split(":").pop();
      if (key === "v") reading = false;
      if (key !== "c") return;
      if (formula && (value === undefined || (type !== "str" && value === "")))
        facts.missing.add(address);
      if (type === "n" && value) {
        check(Number.isFinite(Number(value)), invalid);
        facts.numbers.set(address, value);
      }
    };
    xml.write(new TextDecoder("utf-8", { fatal: true }).decode(content)).close();
    if (!rels) sheets.set(name, facts);
  }
  check(paths.size <= 64 && sheets.size <= 64, "Workbook exceeds the 64 sheet limit.");
  return (id: string) => {
    const facts = sheets.get(paths.get(id) ?? "");
    check(facts, invalid);
    return facts;
  };
}
