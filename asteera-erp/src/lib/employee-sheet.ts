import { inflateRawSync } from "node:zlib";

/** Reads an employee list from the first sheet of an .xlsx file (a zip of XML files). */
export type SheetEmployee = {
  code: string; name: string; phone: string; email: string; position: string; type: "fixed" | "commission" | "production";
  salary: number; joinDate: string; active: boolean; company: "Asteera" | "Aroni";
};

function unzip(buf: Buffer): (name: string) => string {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not an .xlsx file");
  const files = new Map<string, () => string>();
  let at = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
    const nameLength = buf.readUInt16LE(at + 28);
    files.set(buf.toString("utf8", at + 46, at + 46 + nameLength), () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return (method === 0 ? data : inflateRawSync(data, { maxOutputLength: 10_000_000 })).toString("utf8");
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return (name) => files.get(name)?.() ?? "";
}

const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]);
const texts = (xml: string) => decode(Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g), (m) => m[1]).join(""));

/** Rows of the first sheet, each as column letter → text. */
function sheetRows(buf: Buffer): Record<string, string>[] {
  const read = unzip(buf);
  const shared = Array.from(read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g), (m) => texts(m[1]));
  return Array.from(read("xl/worksheets/sheet1.xml").matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g), (row) => {
    const cells: Record<string, string> = {};
    for (const [, attrs, body = ""] of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = /\br="([A-Z]+)/.exec(attrs)?.[1], type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const raw = /<v>([^<]*)<\/v>/.exec(body)?.[1] ?? "";
      const value = type === "s" ? shared[Number(raw)] ?? "" : type === "inlineStr" ? texts(body) : decode(raw);
      if (column && value.trim()) cells[column] = value.trim();
    }
    return cells;
  });
}

/** Excel drops the leading 0 of a mobile number typed as a number. */
const phoneOf = (v: string) => /^1\d{9}$/.test(v) ? `0${v}` : v;
/** A date cell holds days since 30 Dec 1899. */
function dateOf(v: string): string {
  const t = /^\d+(\.\d+)?$/.test(v) ? Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000 : Date.parse(`${v} UTC`);
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : "";
}
const nextColumn = (c: string) => String.fromCharCode(c.charCodeAt(0) + 1);

export function readEmployeeSheet(buf: Buffer): SheetEmployee[] {
  const all = sheetRows(buf);
  const at = all.findIndex((r) => Object.values(r).some((v) => /name/i.test(v)));
  if (at < 0) throw new Error("No header row with a Name column");
  const header = all[at];
  const find = (re: RegExp) => Object.keys(header).find((k) => re.test(header[k])) ?? "";
  const col = {
    code: find(/\bid\b/i), name: find(/name/i), phone: find(/phone|mobile/i), email: find(/e-?mail/i), position: find(/pos+i|desig/i),
    type: find(/type/i), salary: find(/salary/i), joined: find(/join/i), status: find(/status/i), company: find(/company/i),
  };
  // The salary column may have no heading: then it is the one right after the employee type.
  if (!col.salary && col.type && !header[nextColumn(col.type)]) col.salary = nextColumn(col.type);
  return all.slice(at + 1).filter((r) => r[col.name]).map((r) => {
    const v = (k: keyof typeof col) => (col[k] ? r[col[k]] ?? "" : "");
    return {
      code: v("code").slice(0, 20), name: v("name").slice(0, 100), phone: phoneOf(v("phone")).slice(0, 30), email: v("email").slice(0, 150),
      position: v("position").slice(0, 60), type: /comm?is/i.test(v("type")) ? "commission" : /prod|piece/i.test(v("type")) ? "production" : "fixed",
      salary: Math.max(0, Number(v("salary").replace(/,/g, "")) || 0), joinDate: dateOf(v("joined")),
      active: !/in-?active|left/i.test(v("status")), company: /aron|arony/i.test(v("company")) ? "Aroni" : "Asteera",
    };
  });
}
