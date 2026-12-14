import { check } from "./limits";
import { type Book, type Cell, page } from "./model";
import { type Action, type Area, type Message, type Query, letter } from "./protocol";

function raw(cell?: Cell): string {
  if (!cell || cell.kind === "blank" || cell.kind === "missing") return "";
  if (cell.kind === "error") return cell.display;
  return cell.numericSource ?? String(cell.value ?? "");
}
function includes(cell: Cell | undefined, needle: string) {
  return (
    !!cell &&
    (cell.display.toLowerCase().includes(needle) || raw(cell).toLowerCase().includes(needle))
  );
}

// One mapping per active view. Data stays in the original workbook.
export function transform(book: Book, index: number, q: Query) {
  const sheet = book.sheets[index];
  const filter = q.filter.toLowerCase();
  const search = q.search.toLowerCase();
  const accepted = new Set<number>();
  const matches: number[] = [];
  if (filter || search) {
    let remaining = 64 * 1024 * 1024;
    sheet.visit((r, c) => {
      if (!search && q.column !== -1 && c !== q.column) return;
      const cell = sheet.cell(r, c);
      if (!cell) return;
      remaining -= cell.display.length + raw(cell).length;
      check(remaining >= 0, "Too much text to search. Try a smaller sheet.");
      if (filter && (q.column === -1 || c === q.column) && includes(cell, filter)) accepted.add(r);
      if (search && includes(cell, search)) matches.push(r * 1024 + c);
    });
  }
  const order: number[] = [];
  for (let r = q.header ? 1 : 0; r < sheet.rows; r++) if (!filter || accepted.has(r)) order.push(r);
  if (q.sort >= 0) {
    const keys = order.map((r) => {
      const cell = sheet.cell(r, q.sort);
      return { r, key: cell?.kind === "number" ? Number(cell.value) : raw(cell) };
    });
    keys.sort((a, b) => {
      if (a.key === "") return b.key === "" ? 0 : 1;
      if (b.key === "") return -1;
      if (typeof a.key !== typeof b.key) return (typeof a.key === "number" ? -1 : 1) * q.direction;
      return (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) * q.direction;
    });
    keys.forEach(({ r }, i) => {
      order[i] = r;
    });
  }
  if (q.header && sheet.rows) order.unshift(0);
  const positions = new Int32Array(sheet.rows).fill(-1);
  order.forEach((r, i) => {
    positions[r] = i;
  });
  const hits: number[] = [];
  for (const match of matches) {
    const row = positions[Math.floor(match / 1024)];
    if (row >= 0) hits.push(row * 1024 + (match % 1024));
  }
  hits.sort((a, b) => a - b);
  return { sheet: index, order, hits, header: q.header };
}
type View = ReturnType<typeof transform>;

function jsonValue(cell: Cell | undefined, display: boolean): unknown {
  if (!cell) return null;
  if (cell.kind === "blank") return { blank: true };
  if (cell.kind === "missing") return { formula: cell.formula ?? null, missingCache: true };
  let value: unknown = cell.value;
  if (cell.kind === "error") value = { error: cell.display };
  else if (display) value = cell.display;
  else if (
    cell.numericSource &&
    (String(cell.value) !== cell.numericSource ||
      (Number.isInteger(cell.value) && !Number.isSafeInteger(cell.value)))
  ) {
    value = { number: cell.numericSource };
  }
  return cell.formula === undefined ? value : { formula: cell.formula, cached: value };
}
function quote(value: string) {
  return /["\t\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
function escapeCell(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n|\r|\n/g, "<br>");
}
export function tableClipboard(rows: string) {
  const before = "<html><body><!--StartFragment-->";
  const table = `<table>${rows}</table>`;
  const after = "<!--EndFragment--></body></html>";
  const header = (offsets: number[]) =>
    `Version:1.0\r\n${["StartHTML", "EndHTML", "StartFragment", "EndFragment"]
      .map((name, i) => `${name}:${String(offsets[i]).padStart(10, "0")}\r\n`)
      .join("")}`;
  const start = Buffer.byteLength(header([0, 0, 0, 0]));
  const fragment = start + Buffer.byteLength(before);
  const endFragment = fragment + Buffer.byteLength(table);
  const end = endFragment + Buffer.byteLength(after);
  check(end <= 4 * 1024 * 1024, "Formatted table exceeds the 4 MiB HTML limit.");
  return header([start, end, fragment, endFragment]) + before + table + after;
}
export function serialize(
  book: Book,
  view: View,
  area: Area,
  format: "json" | "tsv" | "table",
  display: boolean,
) {
  const { row, col, width, height } = area;
  const sheet = book.sheets[view.sheet];
  check(
    area.sheet === view.sheet &&
      row >= 0 &&
      row + height <= view.order.length &&
      col >= 0 &&
      col + width <= sheet.cols,
    "Selection changed. Select the cells again.",
  );
  check(width * height <= 50000, "Copy up to 50,000 cells at a time.");
  let remaining = 2 * 1024 * 1024;
  let warn = false;
  const htmlRows: string[] = [];
  function line(r: number, asHeader = false) {
    const htmlCells: string[] = [];
    const cells = Array.from({ length: width }, (_, i) => {
      const cell = sheet.cell(r, col + i);
      const text = display ? (cell?.display ?? "") : raw(cell);
      remaining -= text.length + (cell?.formula?.length ?? 0);
      check(remaining >= 0, "Selection exceeds the 2 MiB copy limit.");
      if (format === "json") return jsonValue(cell, asHeader ? false : display);
      if (cell?.kind === "text" && /^\s*[=+@-]/.test(text)) warn = true;
      if (format === "table") {
        const tag = view.header && r === 0 ? "th" : "td";
        htmlCells.push(`<${tag} style="white-space:pre-wrap">${escapeCell(text)}</${tag}>`);
      }
      return quote(text);
    });
    if (format === "table") htmlRows.push(`<tr>${htmlCells.join("")}</tr>`);
    return cells;
  }
  const rows = Array.from({ length: height }, (_, i) => line(view.order[row + i]));
  const text =
    format === "json"
      ? JSON.stringify({ headers: view.header ? line(0, true) : null, rows })
      : rows.map((r) => r.join("\t")).join("\n");
  check(Buffer.byteLength(text) <= 2 * 1024 * 1024, "Selection exceeds the 2 MiB copy limit.");
  const html = format === "table" ? tableClipboard(htmlRows.join("")) : undefined;
  return html === undefined ? { text, warn } : { text, warn, html };
}

export function session(book: Book) {
  let current: View | undefined;
  let revision = -1;
  let index = 0;
  return (action: Action): Message | undefined => {
    if (action.type === "query") {
      current = transform(book, action.sheet, action.query);
      revision = action.revision;
      index = 0;
    }
    if (!current || revision !== action.revision || current.sheet !== action.sheet) return;
    const { order, hits, sheet } = current;
    switch (action.type) {
      case "query":
      case "seek": {
        if (action.type === "seek" && hits.length)
          index = (index + action.step + hits.length) % hits.length;
        const hit = hits[index];
        return {
          type: "view",
          revision,
          total: order.length,
          count: hits.length,
          index,
          seek: action.type === "seek",
          point: hits.length ? { row: Math.floor(hit / 1024), col: hit % 1024 } : undefined,
        };
      }
      case "page": {
        const a = action.area;
        if (a.row + a.height > order.length) return;
        const cells = page(book, a, order);
        if (cells)
          return {
            type: "page",
            revision,
            area: a,
            cells,
            sourceRows: order.slice(a.row, a.row + a.height),
          };
        return;
      }
      case "inspect": {
        const { row, col } = action.point;
        if (row >= order.length) return;
        const cell = book.sheets[sheet].cell(order[row], col);
        const value = raw(cell);
        check(
          (cell?.formula?.length ?? 0) + value.length + (cell?.display.length ?? 0) <= 1024 * 1024,
          "Cell is too large to inspect.",
        );
        return {
          type: "detail",
          revision,
          point: action.point,
          cell: {
            address: letter(col) + (order[row] + 1),
            kind: cell?.kind ?? "absent",
            stored: value,
            display: cell?.display ?? "",
            formula: cell?.formula,
            format: cell?.format?.toString(),
            missing: cell?.kind === "missing",
          },
        };
      }
      case "copy":
        return {
          type: "clipboard",
          revision,
          format: action.format,
          privateCopy: action.privateCopy,
          ...serialize(
            book,
            current,
            action.area,
            action.format,
            action.format === "table" || action.display,
          ),
        };
    }
  };
}
