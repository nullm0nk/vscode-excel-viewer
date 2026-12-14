import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import XLSX from "xlsx";

export function workbook() {
  const book = XLSX.utils.book_new();
  const add = (name, rows) =>
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  const clients = [
    "Harbor Studio",
    "Cedar & Pine",
    "Summit Supply",
    "Fieldwork Labs",
    "Alpine Works",
    "Marlow Books",
    "Westport Design",
    "Willow Market",
    "Orbit Audio",
    "Beacon Glass",
    "Canyon Studio",
    "Delta Print",
    "Birch & Co.",
    "Redwood Labs",
    "Lumen Supply",
    "Daybreak Press",
  ];
  const cities = [
    "Portland",
    "Austin",
    "Seattle",
    "New York",
    "London",
    "Montréal",
    "Denver",
    "Chicago",
    "San Diego",
    "Boston",
    "Bristol",
    "Toronto",
    "San Francisco",
    "Atlanta",
    "Vancouver",
    "Nashville",
  ];
  const orders = Array.from({ length: 1250 }, (_, i) => {
    const j = (i * 7 + Math.floor(i / 16) * 3) % clients.length;
    return [
      String(1234 + i).padStart(8, "0"),
      clients[j],
      cities[j],
      `2026-12-${String(13 - Math.floor((i % 50) / 4)).padStart(2, "0")}`,
      ["Shipped", "In transit", "Pending", "Delivered", "Delivered", "Shipped", "Pending"][i % 7],
      1 + ((i * 17 + 3) % 23),
      { t: "n", v: (12550 + ((i * 7139) % 122000)) / 100, z: '"$"#,##0.00' },
      ["Standard", "Express", "Pickup"][i % 3],
    ];
  });
  add("Orders", [
    ["Order ID", "Customer", "City", "Order date", "Status", "Units", "Amount", "Delivery"],
    ...orders,
  ]);
  add("Customers", [
    ["Customer", "City", "Account number"],
    ...clients.map((client, i) => [client, cities[i], String(9223372036854775807n - BigInt(i))]),
  ]);
  add("Summary", [
    ["Metric", "Result"],
    ["Total orders", { t: "n", f: "COUNTA(Orders!A2:A1251)", v: 1250 }],
    ["Uncached", { t: "n", f: "1+1" }],
    ["Reference", { t: "s", v: "00001234" }],
  ]);
  add("Empty", []);
  return XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true });
}

export function fixtures(dir) {
  mkdirSync(dir, { recursive: true });
  const csv = ["customer_id,account_number,reference,region,Note,Note,"];
  const tsv = ["SKU\tProduct\tWarehouse\tIn stock\tAisle\tUpdated"];
  for (let i = 0; i < 10000; i++) {
    const note = i === 9999 ? "SEARCH_TARGET_FAR_ROW" : i % 3 ? "In stock" : '"Priority, local"';
    csv.push(
      [
        String(1234 + i).padStart(8, "0"),
        String(9223372036854775807n - BigInt(i)),
        ["1E10", "NULL", "01/02/2026"][i % 3],
        ["West", "East", "Central", "North"][i % 4],
        note,
        " spaced ",
        "",
      ].join(","),
    );
    tsv.push(
      [
        `SKU-${String(i + 11).padStart(5, "0")}`,
        [
          "Cotton paper",
          "Ink cartridge",
          "Desk lamp",
          "Pencil set",
          "Canvas tote",
          "Brass ruler",
          "Folder",
          "Binder clips",
        ][i % 8],
        ["Seattle", "Portland", "Vancouver"][i % 3],
        (i * 23 + 8) % 181,
        `B${(i % 14) + 1}`,
        "2026-12-12",
      ].join("\t"),
    );
  }
  for (const [name, content] of Object.entries({
    "orders.xlsx": workbook(),
    "accounts.csv": `\ufeff${csv.join("\r\n")}`,
    "inventory.tsv": tsv.join("\n"),
  })) {
    writeFileSync(join(dir, name), content, { flag: "wx" });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = resolve(".test-data");
  if (!existsSync(dir)) fixtures(dir);
  else console.log("Existing .test-data preserved.");
}
