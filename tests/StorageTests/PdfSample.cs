using System.Globalization;
using System.Text;

/// <summary>Small local test documents generated without using anyone's library.</summary>
internal static class PdfSample
{
    public static string Write(string folder, string name, int pageCount = 3,
        string title = "Fast Retrieval of Local Literature", string? suffix = null, int lines = 2)
    {
        string filename = Path.GetFullPath(Path.Combine(folder, name + ".pdf"));
        static string String(string s) => s.Replace("\\", "\\\\").Replace("(", "\\(").Replace(")", "\\)");
        using var output = new FileStream(filename, FileMode.CreateNew, FileAccess.Write);
        void Put(string s) => output.Write(Encoding.ASCII.GetBytes(s));
        var offsets = new List<long> { 0 };
        void AddObject(string text)
        {
            int n = offsets.Count;
            offsets.Add(output.Position);
            Put($"{n} 0 obj\n{text}\nendobj\n");
        }

        Put("%PDF-1.4\n");
        AddObject("<< /Type /Catalog /Pages 2 0 R >>");
        AddObject($"<< /Type /Pages /Count {pageCount} /Kids [ {string.Join(' ', Enumerable.Range(0, pageCount).Select(i => $"{5 + 2 * i} 0 R"))} ] >>");
        AddObject($"<< /Title ({String(title)}) /Author (Test Authors) /CreationDate (D:20250815000000Z) >>");
        AddObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
        for (int i = 1; i <= pageCount; ++i)
        {
            int stream = offsets.Count + 1;
            AddObject($"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents {stream} 0 R >>");
            var text = new StringBuilder("BT /F1 19 Tf 50 735 Td (Fast Retrieval of Local Literature) Tj /F1 10 Tf 0 -30 Td\n");
            if (i == 1)
            {
                text.AppendLine($"(doi:10.0000/lit.local{suffix} arXiv:2501.01234v2) Tj 0 -20 Td");
                text.AppendLine("(Abstract) Tj 0 -20 Td");
                text.AppendLine("(We present a simple test fixture for reliably importing papers and saving highlights.) Tj 0 -20 Td");
                text.AppendLine("(1 Introduction) Tj 0 -20 Td");
            }
            if (i == 2) text.AppendLine("(Cross-modal corpus discovery, 77% and mixed _quotes_.) Tj 0 -16 Td");
            for (int j = 0; j < lines; ++j)
                text.AppendLine($"(A row of text for local indexing - reading paper {suffix ?? "A"} on page {i} line {j + 1}.) Tj 0 -12 Td");
            text.AppendLine("ET");
            var streamData = text.ToString();
            AddObject($"<< /Length {Encoding.ASCII.GetByteCount(streamData)} >>\nstream\n{streamData}endstream");
        }
        long trailer = output.Position;
        Put($"xref\n0 {offsets.Count}\n0000000000 65535 f \n");
        foreach (long offset in offsets.Skip(1))
            Put(offset.ToString("D10", CultureInfo.InvariantCulture) + " 00000 n \n");
        Put($"trailer\n<< /Size {offsets.Count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n{trailer}\n%%EOF\n");
        return filename;
    }
}
