import { parse } from "csv-parse/sync";
import XLSX = require("xlsx");
import { inspect, unpack } from "./archive";
import { check, dimensions, MAX_FILE, PreviewError } from "./limits";
import { type Area, type Sheet, type Display, validArea, letter } from "./protocol";

export interface Cell {
  kind: "text" | "number" | "boolean" | "error" | "blank" | "missing";
  value?: string | number | boolean;
  display: string;
  formula?: string;
  numericSource?: string;
  format?: string | number;
}
export interface Source extends Omit<Sheet, "widths" | "labels"> {
  visit: (fn: (r: number, c: number) => void) => void;
  cell: (row: number, col: number) => Cell | undefined;
}
export interface Book {
  format: string;
  hidden: number;
  sheets: Source[];
  date1904?: boolean;
  delimiter?: string;
}
function delimited(data: Buffer, format: string, override?: string): Book {
  const bad = "Expected a UTF-8 text file. Check the encoding and try again.";
  check(!data.includes(0), bad);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new PreviewError(bad);
  }
  let count = 0,
    cols = 0,
    rows = 0;
  const delimiter = override || (format === "TSV" ? "\t" : detect(text));
  const records: string[][] = parse(text, {
    delimiter,
    relax_column_count: true,
    // Stop pathological single records before allocating a huge field array.
    cast(value, context) {
      dimensions(0, context.index + 1);
      return value;
    },
    record_delimiter: ["\r\n", "\n", "\r"],
    max_record_size: 262144,
    on_record(record: string[]) {
      count += record.length;
      check(count <= 1000000, "Table exceeds the 1,000,000 field limit.");
      cols = Math.max(cols, record.length);
      dimensions(++rows, cols);
      return record;
    },
  });
  return {
    format,
    hidden: 0,
    delimiter,
    sheets: [
      {
        name: "Table",
        rows,
        cols,
        ragged: records.some((r) => r.length !== cols),
        visit: (fn) => {
          for (const [r, line] of records.entries()) for (let c = 0; c < line.length; c++) fn(r, c);
        },
        cell: (r, c) => {
          const value = records[r]?.[c];
          return value === undefined ? undefined : { kind: "text", value, display: value };
        },
      },
    ],
  };
}
async function excel(data: Buffer): Promise<Book> {
  const files = await unpack(data);
  const factsFor = inspect(files);
  // Pinned CE exposes parse_zip in its Node entry point but omits it from the typings.
  const reader = XLSX as typeof XLSX & {
    parse_zip(zip: { files: typeof files }, options: XLSX.ParsingOptions): XLSX.WorkBook;
  };
  const workbook = reader.parse_zip(
    { files },
    { cellFormula: true, cellNF: true, sheetStubs: true, cellHTML: false, xlfn: true, WTF: true },
  );
  const sheets: Source[] = [];
  const meta = workbook.Workbook?.Sheets;
  check(meta?.length && meta.length <= 64, "No supported worksheets found.");
  for (const [i, name] of workbook.SheetNames.entries()) {
    check(name.length <= 255, "Worksheet name exceeds preview limits.");
    if (meta[i].Hidden) continue;
    const sheet = workbook.Sheets[name];
    check(sheet && Object.hasOwn(workbook.Sheets, name), "Worksheet could not be read.");
    const facts = factsFor((meta[i] as { id: string }).id);
    sheets.push({
      name,
      rows: facts.rows,
      visit: (fn) => {
        for (const key of Object.keys(sheet)) {
          if (key.startsWith("!")) continue;
          const { r, c } = XLSX.utils.decode_cell(key);
          if (r >= 0 && r < facts.rows && c >= 0 && c < facts.cols) fn(r, c);
        }
      },
      cols: facts.cols,
      cell: (r, c) => {
        const key = letter(c) + (r + 1);
        const x: XLSX.CellObject | undefined = sheet[key];
        if (!x) return;
        const formula = x.f;
        if (facts.missing.has(key)) return { kind: "missing", formula, display: "No cached value" };
        const numericSource = facts.numbers.get(key);
        const base = { formula, format: x.z, numericSource };
        if (x.t === "z") return { ...base, kind: "blank", display: "" };
        const kind =
          x.t === "n" ? "number" : x.t === "b" ? "boolean" : x.t === "e" ? "error" : "text";
        const value = x.v as string | number | boolean;
        // General formatting can round large identifiers or use scientific notation.
        const display =
          numericSource && (!x.z || x.z === "General")
            ? numericSource
            : kind === "text"
              ? String(value ?? "")
              : (x.w ?? String(value ?? ""));
        return { ...base, kind, value, display };
      },
    });
  }
  check(sheets.length, "This workbook has no visible worksheets.");
  return {
    format: "XLSX",
    hidden: meta.length - sheets.length,
    sheets,
    date1904: !!workbook.Workbook?.WBProps?.date1904,
  };
}
export async function load(data: Buffer, format: string, delimiter?: string) {
  check(data.length <= MAX_FILE, "File exceeds the 12 MiB preview limit.");
  check(["XLSX", "CSV", "TSV"].includes(format), "Choose an XLSX, CSV or TSV file.");
  if (format === "XLSX") return excel(data);
  return delimited(data, format, delimiter);
}

export function page(book: Book, area: Area, order?: number[]): Display[][] | undefined {
  if (!validArea(area, book.sheets)) return;
  const { sheet, row, col, height, width } = area;
  const source = book.sheets[sheet];
  let budget = 256 * 1024;
  return Array.from({ length: height }, (_, i) =>
    Array.from({ length: width }, (_, j) => {
      const cell = source.cell(order ? order[row + i] : row + i, col + j);
      if (!cell) return null;
      const text = cell.display;
      const end = Math.min(text.length, 2048, budget);
      budget -= end;
      return {
        kind: cell.kind,
        text: end === text.length ? text : `${text.slice(0, end)}… [preview clipped]`,
      };
    }),
  );
}

export function summary(source: Source): Sheet {
  const { name, rows, cols, ragged } = source;
  const widths = Array.from({ length: cols }, (_, c) => {
    let chars = 0;
    for (let r = 0; r < Math.min(32, rows); r++) {
      chars = Math.max(chars, source.cell(r, c)?.display.length ?? 0);
    }
    return Math.max(112, Math.min(315, chars * 8 + 34));
  });
  const labels = widths.map((_, i) => source.cell(0, i)?.display.slice(0, 48) ?? "");
  return { name, rows, cols, ragged, widths, labels };
}

// Prefer the extension default. Only override comma for a consistent multi-row sample.
function detect(text: string) {
  for (const delimiter of [",", ";", "\t", "|"]) {
    try {
      const rows: string[][] = parse(text.slice(0, 16384), {
        delimiter,
        to: 8,
        relax_column_count: true,
      });
      if (delimiter === "," && rows.some((r) => r.length > 1)) return delimiter;
      if (rows.length >= 2 && rows[0].length > 1 && rows.every((r) => r.length === rows[0].length))
        return delimiter;
    } catch {
      /* The full parser will report malformed records. */
    }
  }
  return ",";
}
