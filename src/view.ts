import { type Message, type Point, type Query, type Area, type Sheet, letter } from "./protocol";
declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): { sheet?: string } | undefined;
  setState(state: { sheet: string }): void;
};
const api = acquireVsCodeApi();
const element = (id: string) => document.getElementById(id) as HTMLElement;
const grid = element("grid"),
  surface = element("surface"),
  columns = element("columns");
const rows = element("rows"),
  notice = element("notice"),
  tabs = element("tabs"),
  action = element("action");
const rowHeight = 30,
  gutter = 62;
let sheets: Sheet[] = [];
let active = 0,
  version = 0,
  waiting = false,
  hidden = 0;
let left: number[] = [];
let painted: Area | undefined;
let frame = 0;

function post(type: string, data: object = {}) {
  api.postMessage({ type, version, sheet: active, revision, ...data });
}
function node(tag: string, text: string, cls: string) {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function status(title: string, detail: string, label: string) {
  grid.hidden = true;
  notice.hidden = false;
  element("heading").textContent = title;
  element("detail").textContent = detail;
  action.hidden = !label;
  action.textContent = label;
  action.onclick = () => post(label === "Cancel" ? "cancel" : "reload");
}

function switchTo(index: number) {
  active = index;
  const sheet = sheets[index];
  api.setState({ sheet: sheet.name });
  element("name").textContent = sheet.name;
  for (const [i, tab] of Array.from(tabs.children).entries()) {
    tab.setAttribute("aria-pressed", String(i === index));
    if (i === index) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  left = [gutter];
  for (const width of sheet.widths) left.push(left[left.length - 1] + width);
  surface.style.width = `${left[sheet.cols]}px`;
  grid.setAttribute("aria-colcount", String(sheet.cols + 1));
  headers.checked = true;
  options.hidden = true;
  filterButton.setAttribute("aria-expanded", "false");
  fillColumns();
  reset();
}

function visible(): Area {
  const sheet = sheets[active];
  const row = Math.min(total - 1, Math.floor(grid.scrollTop / rowHeight));
  const height = Math.min(total - row, Math.ceil(grid.clientHeight / rowHeight) + 1);
  let col = 0;
  while (col + 1 < sheet.cols && left[col + 1] <= grid.scrollLeft + gutter) col++;
  let end = col + 1;
  while (end < sheet.cols && left[end] < grid.scrollLeft + grid.clientWidth) end++;
  return { sheet: active, row, col, height, width: end - col };
}
function covers(a: Area, b: Area) {
  return (
    a.sheet === b.sheet &&
    a.row <= b.row &&
    a.col <= b.col &&
    a.row + a.height >= b.row + b.height &&
    a.col + a.width >= b.col + b.width
  );
}
function request() {
  frame = 0;
  if (busy || waiting || grid.hidden || !grid.clientWidth) return;
  const v = visible();
  if (painted && covers(painted, v)) return;
  const sheet = sheets[active];
  const row = Math.max(0, v.row - 8),
    col = Math.max(0, v.col - 2);
  const width = Math.min(sheet.cols - col, v.width + 4, 80);
  const height = Math.min(total - row, v.height + 16, 192);
  waiting = true;
  post("page", { area: { sheet: active, row, col, height, width } });
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(request);
}
function render({ area, cells, sourceRows }: Extract<Message, { type: "page" }>) {
  waiting = false;
  if (grid.hidden) return;
  if (area.sheet !== active || !covers(area, visible())) {
    schedule();
    return;
  }
  painted = area;
  const widths = sheets[active].widths;
  const corner = node("div", "", "index");
  corner.setAttribute("role", "columnheader");
  columns.replaceChildren(corner);
  function add(parent: HTMLElement, c: number, kind: string, text: string, role: string) {
    const el = node("div", text, `cell ${kind}`);
    el.setAttribute("role", role);
    el.setAttribute("aria-colindex", String(c + 2));
    el.style.left = `${left[c]}px`;
    el.style.width = `${widths[c]}px`;
    if (text) el.title = text;
    parent.append(el);
  }
  for (let i = 0; i < area.width; i++) {
    const c = area.col + i;
    add(
      columns,
      c,
      "letter",
      letter(c) + (Number(sort.value) === c ? (direction === 1 ? " ↑" : " ↓") : ""),
      "columnheader",
    );
    const head = columns.lastElementChild as HTMLElement;
    head.title = `Sort by ${letter(c)} · Drag right edge to resize`;
    head.onclick = () => {
      if (Number(sort.value) !== c) {
        sort.value = String(c);
        direction = 1;
      } else if (direction === 1) direction = -1;
      else {
        sort.value = "-1";
        direction = 1;
      }
      apply();
    };
    const grip = node("span", "", "grip");
    grip.onclick = (e) => e.stopPropagation();
    grip.onpointerdown = (e) => {
      e.stopPropagation();
      const x = e.clientX,
        old = widths[c];
      const done = (end: PointerEvent) => {
        widths[c] = Math.max(70, Math.min(720, old + end.clientX - x));
        for (let i = c; i < widths.length; i++) left[i + 1] = left[i] + widths[i];
        surface.style.width = `${left[widths.length]}px`;
        painted = undefined;
        schedule();
      };
      window.addEventListener("pointerup", done, { once: true });
    };
    head.append(grip);
  }
  const body = document.createDocumentFragment();
  for (const [i, line] of cells.entries()) {
    const r = area.row + i;
    const row = node("div", "", "row");
    row.style.top = `${(r + 1) * rowHeight}px`;
    row.setAttribute("role", "row");
    row.setAttribute("aria-rowindex", String(r + 2));
    const number = node("div", String(sourceRows[i] + 1), "index");
    number.dataset.row = String(r);
    number.setAttribute("role", "rowheader");
    row.append(number);
    for (const [j, cell] of line.entries()) {
      add(row, area.col + j, cell?.kind ?? "", cell?.text ?? "", "gridcell");
      const el = row.lastElementChild as HTMLElement;
      el.dataset.row = String(r);
      el.dataset.col = String(area.col + j);
      el.id = `cell-${r}-${area.col + j}`;
    }
    body.append(row);
  }
  rows.replaceChildren(body);
  highlight();
}

const input = (id: string) => element(id) as HTMLInputElement;
const select = (id: string) => element(id) as HTMLSelectElement;
const search = input("search"),
  filter = input("filter"),
  field = select("field"),
  sort = select("sort"),
  headers = input("header");
const options = element("options"),
  filterButton = element("filterButton"),
  inspector = element("inspector");
const line = element("detailLine"),
  address = element("address"),
  count = element("count");
let revision = 0,
  total = 0,
  busy = false,
  direction: 1 | -1 = 1,
  matches = 0;
let anchor: Point | undefined, cursor: Point | undefined;
let timer = 0,
  feedbackTimer = 0;
function feedback(text: string) {
  clearTimeout(feedbackTimer);
  element("feedback").textContent = text;
  feedbackTimer = window.setTimeout(() => (element("feedback").textContent = ""), 3500);
}
function fillColumns() {
  const labels = sheets[active]?.labels ?? [];
  for (const control of [sort, field]) {
    const before = control.value;
    control.replaceChildren(new Option(control === sort ? "Original order" : "All columns", "-1"));
    labels.forEach((label, c) => {
      control.add(
        new Option(letter(c) + (headers.checked && label ? ` · ${label}` : ""), String(c)),
      );
    });
    if (before && Number(before) < labels.length) control.value = before;
  }
}
function reset() {
  search.value = filter.value = "";
  field.value = sort.value = "-1";
  direction = 1;
  apply();
}
function apply() {
  clearTimeout(timer);
  timer = 0;
  if (!sheets.length) return;
  revision++;
  busy = true;
  waiting = false;
  painted = cursor = anchor = undefined;
  line.textContent = "Select a cell to inspect its value";
  address.textContent = "—";
  inspector.replaceChildren();
  closeDetails();
  count.textContent = search.value ? "…" : "";
  matches = 0;
  grid.removeAttribute("aria-activedescendant");
  const query: Query = {
    header: headers.checked,
    search: search.value,
    filter: filter.value,
    column: Number(field.value),
    sort: Number(sort.value),
    direction,
  };
  element("direction").textContent = direction === 1 ? "Ascending" : "Descending";
  element("reset").hidden = !query.search && !query.filter && query.sort === -1;
  filterButton.classList.toggle("enabled", !!query.filter);
  post("query", { query });
}
function delayed() {
  clearTimeout(timer);
  timer = 0;
  timer = window.setTimeout(apply, 200);
}
function seek(step: 1 | -1) {
  if (timer) {
    apply();
    return;
  }
  if (matches) post("seek", { step });
}
function range() {
  if (!anchor || !cursor) return;
  return {
    sheet: active,
    row: Math.min(cursor.row, anchor.row),
    col: Math.min(cursor.col, anchor.col),
    width: Math.abs(cursor.col - anchor.col) + 1,
    height: Math.abs(cursor.row - anchor.row) + 1,
  };
}
function highlight() {
  const a = range();
  if (!a || !cursor) return;
  const id = `cell-${cursor.row}-${cursor.col}`;
  for (const el of rows.querySelectorAll<HTMLElement>(".cell")) {
    const r = Number(el.dataset.row),
      c = Number(el.dataset.col);
    const selected = r >= a.row && r < a.row + a.height && c >= a.col && c < a.col + a.width;
    el.classList.toggle("chosen", selected);
    el.classList.toggle("current", el.id === id);
    el.setAttribute("aria-selected", String(selected));
  }
  if (document.getElementById(id)) grid.setAttribute("aria-activedescendant", id);
  else grid.removeAttribute("aria-activedescendant");
}
function move(row: number, col: number, extend = false, center = false) {
  if (busy || !total || grid.hidden) return;
  row = Math.min(total - 1, Math.max(0, row));
  col = Math.min(sheets[active].cols - 1, Math.max(0, col));
  cursor = { row, col };
  if (!extend || !anchor) anchor = cursor;
  const top = row * rowHeight;
  if (center) grid.scrollTop = top - grid.clientHeight / 2 + rowHeight;
  else if (top < grid.scrollTop) grid.scrollTop = top;
  else if (top + 2 * rowHeight > grid.scrollTop + grid.clientHeight)
    grid.scrollTop = top + 2 * rowHeight - grid.clientHeight;
  if (left[col] < grid.scrollLeft + gutter) grid.scrollLeft = left[col] - gutter;
  else if (left[col + 1] > grid.scrollLeft + grid.clientWidth)
    grid.scrollLeft = left[col + 1] - grid.clientWidth;
  highlight();
  post("inspect", { point: cursor });
  schedule();
}
function describe(cell: Extract<Message, { type: "detail" }>["cell"]) {
  const area = range();
  if (!area) return;
  const size = area.width * area.height > 1 ? ` · ${area.height} × ${area.width}` : "";
  address.textContent = `${cell.address + size}  ⌄`;
  const fields: [string, string][] = [];
  if (cell.formula !== undefined) fields.push(["Formula", `=${cell.formula}`]);
  if (cell.missing) fields.push(["Cache", "No saved result"]);
  else if (cell.kind !== "absent" && cell.kind !== "blank") {
    fields.push([
      cell.formula !== undefined ? "Cached" : "Stored",
      cell.kind === "text" ? JSON.stringify(cell.stored) : cell.stored,
    ]);
    if (cell.display !== cell.stored) fields.push(["Displayed", cell.display]);
  }
  line.replaceChildren(node("span", cell.kind, "type"));
  inspector.replaceChildren();
  for (const [label, value] of fields) {
    line.append(node("span", label, "label"), node("span", value, "value"));
    inspector.append(node("span", label, "label"), node("span", value, "value"));
  }
  if (!fields.some(([label]) => label === "Displayed")) {
    inspector.append(node("span", "Displayed", "label"), node("span", cell.display, "value"));
  }
  if (cell.format)
    inspector.append(node("span", "Format", "label"), node("span", cell.format, "value"));
}
function closeDetails() {
  inspector.hidden = true;
  address.setAttribute("aria-expanded", "false");
}
address.onclick = () => {
  if (!cursor) return;
  inspector.hidden = !inspector.hidden;
  address.setAttribute("aria-expanded", String(!inspector.hidden));
};
function copy(format: "tsv" | "json" | "table") {
  const area = range();
  if (!area || busy || timer) {
    feedback("Select cells first");
    return;
  }
  post("copy", {
    area,
    format,
    display: select("mode").value === "shown",
    privateCopy: (document.getElementById("privateCopy") as HTMLInputElement | null)?.checked,
  });
}
element("tsv").onclick = () => copy("tsv");
element("json").onclick = () => copy("json");
document.getElementById("table")?.addEventListener("click", () => copy("table"));
element("prev").onclick = () => seek(-1);
element("next").onclick = () => seek(1);
search.oninput = filter.oninput = delayed;
search.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    seek(e.shiftKey ? -1 : 1);
  }
  if (e.key === "Escape") {
    e.preventDefault();
    grid.focus();
  }
};
filter.onkeydown = (e) => {
  if (e.key === "Enter") apply();
};
field.onchange = apply;
sort.onchange = () => {
  direction = 1;
  apply();
};
headers.onchange = () => {
  fillColumns();
  apply();
};
element("direction").onclick = () => {
  if (sort.value === "-1") sort.value = String(cursor?.col ?? 0);
  direction = direction === 1 ? -1 : 1;
  apply();
};
filterButton.onclick = () => {
  options.hidden = !options.hidden;
  filterButton.setAttribute("aria-expanded", String(!options.hidden));
  if (!options.hidden) filter.focus();
};
input("delimiter").onchange = () => {
  const value = input("delimiter").value;
  if (/["\r\n\0]/.test(value)) {
    feedback("Invalid delimiter");
    return;
  }
  post("delimiter", { value });
};
element("tabDelimiter").onclick = () => post("delimiter", { value: "\t" });
element("reset").onclick = reset;
element("reload").onclick = () => post("reload");
window.addEventListener("keydown", (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === "f") {
    e.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (e.key === "F3") {
    e.preventDefault();
    seek(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.target !== grid || !total || busy) return;
  if (ctrl && e.key.toLowerCase() === "c") {
    e.preventDefault();
    copy("tsv");
    return;
  }
  const last = sheets[active].cols - 1;
  let { row, col } = cursor ?? { row: 0, col: 0 };
  const jump = Math.max(1, Math.floor(grid.clientHeight / rowHeight) - 2);
  switch (e.key) {
    case "ArrowUp":
      row = ctrl ? 0 : row - 1;
      break;
    case "ArrowDown":
      row = ctrl ? total - 1 : row + 1;
      break;
    case "ArrowLeft":
      col = ctrl ? 0 : col - 1;
      break;
    case "ArrowRight":
      col = ctrl ? last : col + 1;
      break;
    case "PageUp":
      row -= jump;
      break;
    case "PageDown":
      row += jump;
      break;
    case "Home":
      col = 0;
      if (ctrl) row = 0;
      break;
    case "End":
      col = last;
      if (ctrl) row = total - 1;
      break;
    case "Enter":
      row += e.shiftKey ? -1 : 1;
      break;
    case " ":
      if (e.shiftKey) {
        e.preventDefault();
        anchor = { row, col: 0 };
        move(row, last, true);
      }
      return;
    case "Escape":
      closeDetails();
      break;
    default:
      return;
  }
  e.preventDefault();
  move(row, col, e.shiftKey && e.key !== "Enter");
});
let dragging = false;
function pointer(e: PointerEvent) {
  const target = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
  if (!target) return;
  const row = Number(target.dataset.row),
    col = Number(target.dataset.col);
  if (Number.isNaN(col)) {
    if (e.type === "pointerdown") {
      anchor = { row, col: 0 };
      move(row, sheets[active].cols - 1, true);
    }
    return;
  }
  if (e.type === "pointermove" && cursor?.row === row && cursor.col === col) return;
  move(row, col, e.shiftKey || e.type === "pointermove");
}
rows.onpointerdown = (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  dragging = true;
  grid.focus({ preventScroll: true });
  pointer(e);
};
rows.onpointermove = (e) => {
  if (dragging && e.buttons === 1) pointer(e);
};
window.addEventListener("pointerup", () => {
  dragging = false;
});
grid.onfocus = () => {
  if (!cursor && !dragging && !grid.hidden) move(visible().row, visible().col);
};

function onView(data: Extract<Message, { type: "view" }>) {
  if (data.revision !== revision) return;
  busy = false;
  matches = data.count;
  count.textContent = search.value
    ? matches
      ? `${data.index + 1} / ${matches}`
      : "0 matches"
    : "";
  if (!data.seek) {
    const sheet = sheets[active];
    total = data.total;
    const stats = [
      (filter.value ? `${total.toLocaleString("en-US")} of ` : "") +
        sheet.rows.toLocaleString("en-US") +
        (sheet.rows === 1 ? " row" : " rows"),
      sheet.cols + (sheet.cols === 1 ? " column" : " columns"),
    ];
    if (hidden) stats.push(`${hidden} hidden`);
    if (sheet.ragged) stats.push("Uneven rows");
    element("stats").textContent = stats.join("  ·  ");
    rows.replaceChildren();
    columns.replaceChildren();
    if (!total || !sheet.cols) {
      status(
        filter.value ? "No matching rows" : "Empty sheet",
        filter.value ? "Adjust the filter or reset the view." : "There are no cells to display.",
        "",
      );
      return;
    }
    grid.hidden = false;
    notice.hidden = true;
    grid.setAttribute("aria-rowcount", String(total + 1));
    surface.style.height = `${(total + 1) * rowHeight}px`;
    grid.scrollTo(0, 0);
    schedule();
  }
  if (data.point) move(data.point.row, data.point.col, false, true);
}
window.addEventListener("message", ({ data }: { data: Message & { version: number } }) => {
  if (!data || !Number.isSafeInteger(data.version) || data.version < version) return;
  version = data.version;
  if ("revision" in data && data.revision !== revision) return;
  switch (data.type) {
    case "dirty":
      element("dirty").hidden = !data.dirty;
      return;
    case "feedback":
      feedback(data.message);
      return;
    case "view":
      onView(data);
      return;
    case "page":
      render(data);
      return;
    case "detail":
      if (data.point.row === cursor?.row && data.point.col === cursor?.col) describe(data.cell);
      return;
    case "clipboard":
      return;
  }
  clearTimeout(timer);
  timer = 0;
  waiting = false;
  tabs.replaceChildren();
  rows.replaceChildren();
  columns.replaceChildren();
  element("stats").textContent = "";
  if (data.type !== "book") {
    revision++;
    busy = true;
    cursor = anchor = undefined;
    sheets = [];
    line.textContent = "";
    address.textContent = "—";
    closeDetails();
    element("format").textContent = "";
    element("name").textContent = "Spreadsheet";
    if (data.type === "loading") status("Loading spreadsheet…", "", "Cancel");
    else status("Preview unavailable", data.message, "Retry");
    return;
  }
  sheets = data.sheets;
  hidden = data.hidden;
  element("format").textContent = data.format;
  element("separator").hidden = data.format === "XLSX";
  input("delimiter").value = data.delimiter === "\t" ? "" : (data.delimiter ?? "");
  input("delimiter").placeholder = data.delimiter === "\t" ? "Tab" : "Auto";
  element("modeLabel").hidden = data.format !== "XLSX";
  select("mode").value = "raw";
  if (data.format === "XLSX") {
    sheets.forEach((sheet, i) => {
      const button = node("button", sheet.name, "tab");
      button.title = sheet.name;
      button.onclick = () => switchTo(i);
      tabs.append(button);
    });
  }
  const saved = api.getState()?.sheet;
  switchTo(
    Math.max(
      0,
      sheets.findIndex((s) => s.name === saved),
    ),
  );
});
grid.addEventListener("scroll", schedule);
new ResizeObserver(schedule).observe(grid);
post("ready");
