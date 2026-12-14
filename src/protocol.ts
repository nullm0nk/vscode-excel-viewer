// Area rows are view offsets. The worker maps them to stable source rows.
export interface Sheet {
  name: string;
  rows: number;
  cols: number;
  widths: number[];
  ragged?: boolean;
  labels: string[];
}
export interface Area {
  sheet: number;
  row: number;
  col: number;
  height: number;
  width: number;
}
export type Message =
  | { type: "loading" }
  | { type: "error"; message: string }
  | { type: "book"; sheets: Sheet[]; hidden: number; format: string; delimiter?: string }
  | { type: "dirty"; dirty: boolean }
  | { type: "feedback"; message: string }
  | {
      type: "view";
      revision: number;
      total: number;
      count: number;
      index: number;
      point?: Point;
      seek: boolean;
    }
  | { type: "detail"; revision: number; point: Point; cell: Inspection }
  | {
      type: "clipboard";
      revision: number;
      text: string;
      warn: boolean;
      format: string;
      html?: string;
      privateCopy?: boolean;
    }
  | { type: "page"; revision: number; area: Area; cells: Display[][]; sourceRows: number[] };

export type Display = { text: string; kind: string } | null;
export function validArea(
  a: unknown,
  sheets: Pick<Sheet, "rows" | "cols">[],
  copying = false,
): a is Area {
  if (!a || typeof a !== "object") return false;
  const { sheet, row, col, height, width } = a as Area;
  return (
    [sheet, row, col, height, width].every(Number.isSafeInteger) &&
    sheet >= 0 &&
    sheet < sheets.length &&
    row >= 0 &&
    row < 100000 &&
    col >= 0 &&
    col < 1024 &&
    height > 0 &&
    (copying || height <= 192) &&
    width > 0 &&
    (copying || width <= 80) &&
    row + height <= sheets[sheet].rows &&
    col + width <= sheets[sheet].cols
  );
}

export function letter(column: number) {
  let label = "";
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26))
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
  return label;
}

export type Point = { row: number; col: number };
export interface Query {
  search: string;
  filter: string;
  column: number;
  sort: number;
  direction: 1 | -1;
  header: boolean;
}
export interface Inspection {
  address: string;
  kind: string;
  stored: string;
  display: string;
  formula?: string;
  format?: string;
  missing: boolean;
}
type Request = { sheet: number; revision: number };
export type Action = Request &
  (
    | { type: "query"; query: Query }
    | { type: "seek"; step: 1 | -1 }
    | { type: "inspect"; point: Point }
    | {
        type: "copy";
        area: Area;
        format: "tsv" | "json" | "table";
        display: boolean;
        privateCopy?: boolean;
      }
    | { type: "page"; area: Area }
  );

export function validAction(a: Action, sheets: Sheet[]): boolean {
  if (!a || !Number.isSafeInteger(a.sheet) || !Number.isSafeInteger(a.revision)) return false;
  const s = sheets[a.sheet];
  if (!s) return false;
  const column = (c: number) => Number.isInteger(c) && c >= -1 && c < s.cols;
  switch (a.type) {
    case "query": {
      const q = a.query;
      return (
        !!q &&
        [q.search, q.filter].every((x) => typeof x === "string" && x.length <= 256) &&
        column(q.column) &&
        column(q.sort) &&
        (q.direction === 1 || q.direction === -1) &&
        typeof q.header === "boolean"
      );
    }
    case "inspect":
      return (
        !!a.point &&
        column(a.point.col) &&
        a.point.col >= 0 &&
        Number.isInteger(a.point.row) &&
        a.point.row >= 0 &&
        a.point.row < s.rows
      );
    case "seek":
      return a.step === 1 || a.step === -1;
    case "copy":
      return (
        (a.format === "tsv" || a.format === "json" || a.format === "table") &&
        (a.privateCopy === undefined || typeof a.privateCopy === "boolean") &&
        typeof a.display === "boolean" &&
        validArea(a.area, sheets, true) &&
        a.area.sheet === a.sheet
      );
    case "page":
      return validArea(a.area, sheets) && a.area.sheet === a.sheet;
    default:
      return false;
  }
}
