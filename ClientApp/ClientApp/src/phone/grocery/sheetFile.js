// OFFA19d: reads the first sheet of an Excel workbook (.xlsx) or a CSV file as rows of text, on the phone and without internet. What it keeps and how it
// writes numbers is the same as in Modules/Retail/RetailSheetReader.cs.
import { bad } from '../refuse.js';

const UNREADABLE = 'This file could not be read. Use an Excel workbook (.xlsx) or a CSV file.';
const [MOST_BYTES, MOST_OUT, MOST_COLUMNS] = [5 * 1024 * 1024, 80000000, 60];

// The packed parts of a zip (RFC 1951), without waiting: the engine answers at once.
const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BACK = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const BACK_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function treeOf(lengths) {
  const count = new Uint16Array(16);
  lengths.forEach((l) => { count[l] += 1; });
  count[0] = 0;
  const start = new Uint16Array(16);
  for (let i = 1; i < 16; i += 1) start[i] = start[i - 1] + count[i - 1];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((l, symbol) => { if (l) { symbols[start[l]] = symbol; start[l] += 1; } });
  return { count, symbols };
}
export function inflate(input, size) {
  let [at, hold, held, end] = [0, 0, 0, 0];
  let out = new Uint8Array(Math.min(Math.max(size, 1024), MOST_OUT));
  const bits = (n) => {
    while (held < n) { if (at >= input.length) throw new RangeError('zip'); hold |= input[at] << held; at += 1; held += 8; }
    const value = hold & ((1 << n) - 1);
    hold >>>= n; held -= n;
    return value;
  };
  const symbol = ({ count, symbols }) => {
    let [code, first, index] = [0, 0, 0];
    for (let length = 1; length < 16; length += 1) {
      code |= bits(1);
      if (code - count[length] < first) return symbols[index + (code - first)];
      index += count[length]; first = (first + count[length]) << 1; code <<= 1;
    }
    throw new RangeError('zip');
  };
  const put = (byte) => {
    if (end === out.length) { if (end >= MOST_OUT) throw new RangeError('zip'); const more = new Uint8Array(Math.min(end * 2, MOST_OUT)); more.set(out); out = more; }
    out[end] = byte; end += 1;
  };
  const fixed = [treeOf([...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8)]), treeOf(Array(30).fill(5))];
  const trees = () => {
    const [literals, backs, codes] = [bits(5) + 257, bits(5) + 1, bits(4) + 4];
    const first = Array(19).fill(0);
    for (let i = 0; i < codes; i += 1) first[ORDER[i]] = bits(3);
    const tree = treeOf(first);
    const lengths = [];
    while (lengths.length < literals + backs) {
      const s = symbol(tree);
      if (s < 16) lengths.push(s);
      else {
        const [value, times] = s === 16 ? [lengths.at(-1) ?? 0, 3 + bits(2)] : [0, s === 17 ? 3 + bits(3) : 11 + bits(7)];
        for (let i = 0; i < times; i += 1) lengths.push(value);
      }
    }
    return [treeOf(lengths.slice(0, literals)), treeOf(lengths.slice(literals, literals + backs))];
  };
  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);
    if (kind === 3) throw new RangeError('zip');
    if (kind === 0) {
      hold = 0; held = 0;
      const length = input[at] | (input[at + 1] << 8);
      at += 4;
      if (at + length > input.length) throw new RangeError('zip');
      for (let i = 0; i < length; i += 1) put(input[at + i]);
      at += length;
    } else {
      const [literal, back] = kind === 1 ? fixed : trees();
      for (let s = symbol(literal); s !== 256; s = symbol(literal)) {
        if (s < 256) put(s);
        else {
          const length = LENGTHS[s - 257] + bits(LENGTH_BITS[s - 257]);
          const far = symbol(back);
          const from = end - (BACK[far] + bits(BACK_BITS[far]));
          if (!(from >= 0)) throw new RangeError('zip');
          for (let i = 0; i < length; i += 1) put(out[from + i]);
        }
      }
    }
  }
  return out.subarray(0, end);
}

// name -> the text of that part of the zip, or null.
function zipOf(file) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let end = file.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new RangeError('zip');
  const parts = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = 0, n = view.getUint16(end + 10, true); i < n; i += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new RangeError('zip');
    const [name, extra, comment] = [28, 30, 32].map((o) => view.getUint16(at + o, true));
    parts.set(new TextDecoder().decode(file.subarray(at + 46, at + 46 + name)), { how: view.getUint16(at + 10, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), start: view.getUint32(at + 42, true) });
    at += 46 + name + extra + comment;
  }
  return (name) => {
    const part = parts.get(name);
    if (!part) return null;
    const from = part.start + 30 + view.getUint16(part.start + 26, true) + view.getUint16(part.start + 28, true);
    const packed = file.subarray(from, from + part.packed);
    if (part.how !== 0 && part.how !== 8) throw new RangeError('zip');
    return new TextDecoder().decode(part.how === 0 ? packed : inflate(packed, part.size));
  };
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (xml) => xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, cdata, name) => {
  if (cdata !== undefined) return cdata;
  if (name[0] !== '#') return NAMED[name] ?? all;
  return String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
});
const attribute = (tag, name) => { const found = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(tag); return found ? plain(found[1]) : null; };
// The text of an element: every <t> in it, without the phonetic guide <rPh>.
const textOf = (xml) => [...xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => plain(m[1])).join('');

// Excel writes numbers as 8.90123456789E12 or 28.100000000000001: back to 8901234567890 and 28.1.
function numberText(raw) {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || Math.abs(n) >= 1e15) return raw;
  const short = Number(n.toPrecision(15));
  return short.toFixed(6).replace(/\.?0+$/, '').replace(/^-0$/, '0');
}
const columnOf = (reference) => { const letters = /^[A-Z]+/.exec(reference ?? '')?.[0]; return letters ? [...letters].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1 : null; };

function workbook(file, maxRows) {
  const part = zipOf(file);
  const strings = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => textOf(m[1] ?? ''));
  const id = /<(?:\w+:)?sheet\s([^>]*)>/.exec(part('xl/workbook.xml') ?? '');
  const link = id && [...(part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map((m) => m[1]).find((tag) => attribute(tag, 'Id') === /\w+:id="([^"]*)"/.exec(id[1])?.[1]);
  const target = link ? attribute(link, 'Target') : 'worksheets/sheet1.xml';
  const sheet = part(target.startsWith('/') ? target.slice(1) : `xl/${target}`) ?? bad(UNREADABLE);
  const rows = [];
  for (const [, tag, inside = ''] of sheet.matchAll(/<(?:\w+:)?row(?=[\s>/])([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    // Keep the numbers Excel shows: empty rows that the file leaves out count too.
    const number = Number(attribute(tag, 'r')) || rows.length + 1;
    if (number > maxRows * 2 + 100) break;
    while (rows.length < number - 1) rows.push([]);
    const row = [];
    for (const [, cell, value = ''] of inside.matchAll(/<(?:\w+:)?c(?=[\s>/])([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const [column, type] = [columnOf(attribute(cell, 'r')) ?? row.length, attribute(cell, 't')];
      if (column >= MOST_COLUMNS) continue;
      const raw = type === 'inlineStr' ? textOf(value) : plain(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(value)?.[1] ?? '');
      while (row.length <= column) row.push('');
      // #N/A and other errors of a formula count as empty.
      row[column] = { s: () => strings[Number(raw)] ?? '', b: () => (raw === '1' ? 'yes' : 'no'), e: () => '', str: () => raw, inlineStr: () => raw }[type]?.() ?? numberText(raw);
    }
    rows.push(row);
  }
  while (rows.length && rows.at(-1).every((c) => !c.trim())) rows.pop();
  return rows;
}

// CSV: quotes, doubled quotes, CRLF or LF; with ';' when the first line has no ','.
export function parseCsv(text) {
  const clean = text.replace(/^\ufeff+/, '');
  const first = clean.split('\n')[0];
  const separator = first.includes(';') && !first.includes(',') ? ';' : ',';
  const rows = [];
  let [row, field, quoted] = [[], '', false];
  const next = () => { row.push(field); field = ''; };
  for (let i = 0; i < clean.length; i += 1) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { field += '"'; i += 1; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) next();
    else if (c === '\n') { next(); rows.push(row); row = []; } else if (c !== '\r') field += c;
  }
  if (field || row.length) { next(); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}

// Excel saves CSV as UTF-8, as UTF-16 ("Unicode text"), or in the PC's old code page (no Gujarati then).
function csvText(file) {
  if (file[0] === 0xff && file[1] === 0xfe) return new TextDecoder('utf-16le').decode(file.subarray(2)).replaceAll('\t', ',');
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file); } catch { return new TextDecoder('latin1').decode(file); }
}

// base64 comes from install.js.
export function readSheet(base64, maxRows) {
  if (typeof base64 !== 'string') bad('Choose an Excel or CSV file.');
  const file = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (!file.length) bad('The file is empty.');
  if (file.length > MOST_BYTES) bad('The file can be at most 5 MB.');
  if (file[0] === 0xd0 && file[1] === 0xcf && file[2] === 0x11 && file[3] === 0xe0) bad('This is an old Excel file (.xls). Open it in Excel, choose Save As, Excel Workbook (.xlsx), and upload that.');
  if (!(file.length >= 4 && file[0] === 0x50 && file[1] === 0x4b)) return parseCsv(csvText(file));
  try { return workbook(file, maxRows); } catch (e) { if (e instanceof RangeError || e instanceof TypeError) bad(UNREADABLE); throw e; }
}
