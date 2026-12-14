import { open, stat as fileStat } from "node:fs/promises";
import { extname } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { MAX_FILE, PreviewError, check } from "./limits";
import { load, summary } from "./model";
import { session } from "./workflows";
import { type Message, type Action, validAction } from "./protocol";

async function read(path: string) {
  check((await fileStat(path)).isFile(), "Choose a regular spreadsheet file.");
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    check(stat.isFile(), "Choose a regular spreadsheet file.");
    check(stat.size <= MAX_FILE, "File exceeds the 12 MiB preview limit.");
    const bytes = Buffer.alloc(stat.size + 1);
    let n = 0;
    while (n < bytes.length) {
      const { bytesRead } = await file.read(bytes, n, bytes.length - n, n);
      if (!bytesRead) break;
      n += bytesRead;
    }
    check(
      n === stat.size && stat.mtimeMs === (await file.stat()).mtimeMs,
      "File changed during loading. Reload to try again.",
    );
    return bytes.subarray(0, n);
  } finally {
    await file.close();
  }
}
const port = parentPort;
if (!port) throw new Error("Worker port required");
const send = (message: Message) => port.postMessage(message);
async function start() {
  const { path, delimiter } = workerData;
  const format = extname(path).slice(1).toUpperCase();
  const data = await read(path);
  const book = await load(data, format, delimiter);
  const sheets = book.sheets.map(summary);
  send({ type: "book", format, hidden: book.hidden, sheets, delimiter: book.delimiter });
  const handle = session(book);
  port?.on("message", (action: Action) => {
    if (!validAction(action, sheets)) return;
    try {
      const reply = handle(action);
      if (reply) send(reply);
    } catch (error) {
      const message =
        error instanceof PreviewError
          ? error.message
          : "Operation failed. Try a smaller selection.";
      send(action.type === "query" ? { type: "error", message } : { type: "feedback", message });
    }
  });
}
start().catch((error) => {
  const message =
    error instanceof PreviewError
      ? error.message
      : ["ENOENT", "EPERM", "EACCES", "EISDIR"].includes(error.code)
        ? "File unavailable. Check its location and permissions, then reload."
        : String(workerData.path).toLowerCase().endsWith(".xlsx")
          ? "Cannot read this workbook. Check for damage, encryption or unsupported features."
          : "Cannot read this table. Check quoting and the 256 KiB record limit.";
  send({ type: "error", message });
});
