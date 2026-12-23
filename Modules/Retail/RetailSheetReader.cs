using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml;

namespace POSSystem.Retail
{
    // IMP1 (Mahesh, 22 Dec 2026): reads the first sheet of an Excel workbook (.xlsx), or a CSV file, as rows of text. Only what a
    // product list needs: text, numbers and yes/no cells. An .xlsx keeps long barcodes whole; Excel's CSV turns them into 8.9E+12.
    public static class RetailSheetReader
    {
        public const int MaxFileBytes = 5 * 1024 * 1024;
        // An .xlsx is a zip: stop at this many characters of XML and cells, so a small file can't fill the server's memory.
        private const long MaxXml = 80_000_000;
        private const int MaxColumns = 60;
        public const string Unreadable = "This file could not be read. Use an Excel workbook (.xlsx) or a CSV file.";
        public const string OldExcel = "This is an old Excel file (.xls). Open it in Excel, choose Save As, Excel Workbook (.xlsx), and upload that.";

        public sealed class SheetException : Exception
        {
            public SheetException(string message) : base(message) { }
        }

        public static List<List<string>> Read(byte[] file, int maxRows)
        {
            if (file.Length >= 4 && file[0] == 'P' && file[1] == 'K') return Workbook(file, maxRows);
            if (file.Length >= 4 && file[0] == 0xD0 && file[1] == 0xCF && file[2] == 0x11 && file[3] == 0xE0) throw new SheetException(OldExcel);
            return RetailPriceSheet.Parse(Text(file));
        }

        // Excel saves CSV as UTF-8 with a mark, as UTF-16 ("Unicode text"), or in the PC's old code page (no Gujarati then).
        private static string Text(byte[] file)
        {
            if (file.Length >= 2 && file[0] == 0xFF && file[1] == 0xFE) return Encoding.Unicode.GetString(file, 2, file.Length - 2).Replace('\t', ',');
            try { return new UTF8Encoding(false, true).GetString(file); }
            catch (DecoderFallbackException) { return Encoding.Latin1.GetString(file); }
        }

        private static List<List<string>> Workbook(byte[] file, int maxRows)
        {
            try
            {
                using var zip = new ZipArchive(new MemoryStream(file), ZipArchiveMode.Read);
                var strings = SharedStrings(zip);
                var sheet = zip.GetEntry(FirstSheet(zip)) ?? throw new SheetException(Unreadable);
                return Rows(sheet, strings, maxRows);
            }
            catch (Exception e) when (e is InvalidDataException or XmlException or FormatException) { throw new SheetException(Unreadable); }
        }

        private static XmlReader Open(ZipArchiveEntry entry) => XmlReader.Create(entry.Open(),
            new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = MaxXml, CloseInput = true, IgnoreWhitespace = false });

        // The sheet on the first tab: xl/workbook.xml names it, its .rels file says which file that is.
        private static string FirstSheet(ZipArchive zip)
        {
            string? id = null;
            if (zip.GetEntry("xl/workbook.xml") is { } book)
                using (var x = Open(book))
                    while (id == null && x.Read())
                        if (x.NodeType == XmlNodeType.Element && x.LocalName == "sheet")
                            id = x.GetAttribute("id", "http://schemas.openxmlformats.org/officeDocument/2006/relationships")
                                ?? x.GetAttribute("id", "http://purl.oclc.org/ooxml/officeDocument/relationships");
            if (id != null && zip.GetEntry("xl/_rels/workbook.xml.rels") is { } links)
                using (var x = Open(links))
                    while (x.Read())
                        if (x.NodeType == XmlNodeType.Element && x.LocalName == "Relationship" && x.GetAttribute("Id") == id && x.GetAttribute("Target") is { } target)
                            return target.StartsWith('/') ? target.TrimStart('/') : "xl/" + target;
            return "xl/worksheets/sheet1.xml";
        }

        private static List<string> SharedStrings(ZipArchive zip)
        {
            var list = new List<string>();
            if (zip.GetEntry("xl/sharedStrings.xml") is not { } entry) return list;
            using var x = Open(entry);
            while (x.Read())
                if (x.NodeType == XmlNodeType.Element && x.LocalName == "si") list.Add(InnerText(x, "si"));
            return list;
        }

        // The text of an element: every <t> in it (a cell with two fonts has several), without the phonetic guide <rPh>.
        private static string InnerText(XmlReader x, string until)
        {
            if (x.IsEmptyElement) return string.Empty;
            var text = new StringBuilder();
            var depth = x.Depth;
            var inText = false;
            var skip = 0;
            while (x.Read() && !(x.NodeType == XmlNodeType.EndElement && x.LocalName == until && x.Depth == depth))
            {
                if (x.NodeType == XmlNodeType.Element && x.LocalName == "rPh" && !x.IsEmptyElement) skip++;
                else if (x.NodeType == XmlNodeType.EndElement && x.LocalName == "rPh") skip--;
                else if (x.LocalName == "t" && x.NodeType == XmlNodeType.Element) inText = !x.IsEmptyElement;
                else if (x.LocalName == "t" && x.NodeType == XmlNodeType.EndElement) inText = false;
                else if (inText && skip == 0 && x.NodeType is XmlNodeType.Text or XmlNodeType.SignificantWhitespace or XmlNodeType.Whitespace or XmlNodeType.CDATA) text.Append(x.Value);
            }
            return text.ToString();
        }

        private static List<List<string>> Rows(ZipArchiveEntry sheet, List<string> strings, int maxRows)
        {
            var rows = new List<List<string>>();
            using var x = Open(sheet);
            var row = new List<string>();
            while (x.Read())
            {
                if (x.NodeType != XmlNodeType.Element) continue;
                if (x.LocalName == "row")
                {
                    // Keep the numbers Excel shows: empty rows that the file leaves out count too.
                    var number = int.TryParse(x.GetAttribute("r"), NumberStyles.None, CultureInfo.InvariantCulture, out var r) ? r : rows.Count + 1;
                    if (number > maxRows * 2 + 100) break;
                    while (rows.Count < number - 1) rows.Add(new List<string>());
                    row = new List<string>();
                    rows.Add(row);
                }
                else if (x.LocalName == "c")
                {
                    var column = ColumnOf(x.GetAttribute("r")) ?? row.Count;
                    var type = x.GetAttribute("t");
                    var value = CellText(x, type, strings);
                    if (column >= MaxColumns) continue;
                    while (row.Count <= column) row.Add(string.Empty);
                    row[column] = value;
                }
            }
            while (rows.Count > 0 && rows[^1].All(string.IsNullOrWhiteSpace)) rows.RemoveAt(rows.Count - 1);
            return rows;
        }

        // "C12" is column 2.
        private static int? ColumnOf(string? reference)
        {
            if (string.IsNullOrEmpty(reference)) return null;
            var column = 0;
            foreach (var c in reference)
            {
                if (c is < 'A' or > 'Z') break;
                column = column * 26 + (c - 'A' + 1);
                if (column > 20000) break;
            }
            return column == 0 ? null : column - 1;
        }

        private static string CellText(XmlReader x, string? type, List<string> strings)
        {
            if (x.IsEmptyElement) return string.Empty;
            if (type == "inlineStr") return InnerText(x, "c");
            var depth = x.Depth;
            var value = new StringBuilder();
            var inValue = false;
            while (x.Read() && !(x.NodeType == XmlNodeType.EndElement && x.LocalName == "c" && x.Depth == depth))
            {
                if (x.LocalName == "v" && x.NodeType == XmlNodeType.Element) inValue = !x.IsEmptyElement;
                else if (x.LocalName == "v" && x.NodeType == XmlNodeType.EndElement) inValue = false;
                else if (inValue && x.NodeType is XmlNodeType.Text or XmlNodeType.SignificantWhitespace or XmlNodeType.CDATA) value.Append(x.Value);
            }
            var text = value.ToString();
            return type switch
            {
                "s" => int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n < strings.Count ? strings[n] : string.Empty,
                "b" => text == "1" ? "yes" : "no",
                // #N/A and other errors of a formula count as empty.
                "e" => string.Empty,
                "str" => text,
                _ => Number(text)
            };
        }

        // Excel writes numbers as 8.90123456789E12 or 28.100000000000001: back to 8901234567890 and 28.1.
        private static string Number(string text) =>
            double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number) && Math.Abs(number) < 1e15
                ? ((decimal)number).ToString("0.######", CultureInfo.InvariantCulture)
                : text;
    }
}
