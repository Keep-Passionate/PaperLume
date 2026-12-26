using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;
using UglyToad.PdfPig.Exceptions;

namespace PaperLume;

public sealed partial class LibraryStore
{
    private sealed record Hit(string id, int page, string snippet);

    private static readonly Regex WhiteSpace = new(@"\s+", RegexOptions.Compiled);
    private static readonly Regex SoftHyphen = new(@"(?<=[a-z])-[ \t]*[\r\n]\s*(?=[a-z])", RegexOptions.Compiled);
    private static readonly Regex IdeographSpace = new(@"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])", RegexOptions.Compiled);
    private static readonly Regex FindDoi = new(@"(?i)\b10\.\d{4,9}/[-._;()/:A-Z0-9]+", RegexOptions.Compiled);
    private static readonly Regex FindArxiv = new(@"(?i)\barxiv\s*:\s*(\d{4}\.\d{4,5}|[a-z.-]+/\d{7})", RegexOptions.Compiled);
    private static readonly Regex FindSummary = new(
        @"(?ims)(?:^|[\r\n])\s*(?:abstract\b|摘\s*要)[\s:：.—–-]+(.{60,6000}?)(?=\r?\n\s*(?:(?:(?:1|i)[.:、]?\s*)?(?:introduction\b|引言|绪论)|key\s*words?\b|index terms?\b|关键[词字]))",
        RegexOptions.Compiled, TimeSpan.FromMilliseconds(100));

    private static string NormalizePage(string text)
    {
        text = text.Replace("\0", "").Replace("\u00ad", "").Normalize(NormalizationForm.FormKC);
        text = SoftHyphen.Replace(text, "");
        text = IdeographSpace.Replace(text, "");
        return WhiteSpace.Replace(text, " ").Trim();
    }

    private static string GuessTitle(Page page)
    {
        // Require a distinct heading in the upper part of page one. The filename
        // remains the fallback when there is no convincing title or embedded metadata.
        var words = page.GetWords()
            .Where(w => w.BoundingBox.Bottom > page.Height * .48 && w.BoundingBox.Bottom < page.Height * .98
                     && w.BoundingBox.Height > 0 && w.BoundingBox.Width > w.BoundingBox.Height * .25)
            .OrderByDescending(w => w.BoundingBox.Bottom).ToList();
        if (words.Count < 2) return "";
        double max = words.Max(w => w.BoundingBox.Height);
        if (max < 11 || max > 54) return "";
        var heading = words.Where(w => w.BoundingBox.Height >= max * .79).ToList();
        if (heading.Count < 2 || heading.Count > 80) return "";
        var segments = new List<string>();
        double last = heading[0].BoundingBox.Bottom;
        while (heading.Count != 0 && segments.Count < 4)
        {
            double current = heading[0].BoundingBox.Bottom;
            if (last - current > max * 2.1) break;
            var line = heading.TakeWhile(w => current - w.BoundingBox.Bottom < max * .45)
                .OrderBy(w => w.BoundingBox.Left).ToList();
            heading.RemoveRange(0, line.Count);
            segments.Add(string.Join(' ', line.Select(w => w.Text)));
            last = current;
        }
        var title = NormalizePage(string.Join(' ', segments));
        if (title.Length is < 10 or > 360 ||
            Regex.IsMatch(title, @"(?i)^(?:proceedings|copyright|preprint|arxiv:|published as|supplementary material|conference on|appendix)\b"))
            return "";
        return title;
    }

    private static void ApplyMetadata(Session sql, string id, int pages,
        string title, string authors, string doi, string arxiv, string summary)
    {
        // Explicit edits always win, even if a user renamed or tagged the document
        // while the first page was still being decoded.
        sql.Run("""
            UPDATE papers SET pages=@1,
                title=CASE WHEN autoTitle=1 AND @2<>'' THEN @2 ELSE title END,
                titleKey=CASE WHEN autoTitle=1 AND @2<>'' THEN @3 ELSE titleKey END,
                autoTitle=CASE WHEN @2<>'' THEN 0 ELSE autoTitle END,
                authors=CASE WHEN authors='' THEN @4 ELSE authors END,
                doi=CASE WHEN doi='' THEN @5 ELSE doi END,
                arxiv=CASE WHEN arxiv='' THEN @6 ELSE arxiv END,
                abstract=CASE WHEN abstract='' THEN @7 ELSE abstract END
            WHERE id=@0
            """, id, pages, title, TitleKey(title), authors, doi, arxiv, summary);
    }

    public void IndexPending(CancellationToken ct, Action<string> onIndexed)
    {
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            var id = Read(sql => sql.Text("""
                SELECT id FROM papers WHERE indexState='pending' AND deletedAt='' ORDER BY addedAt LIMIT 1
                """));
            if (id == null) return;
            string warning;
            try { warning = IndexPdf(id, ct); }
            catch (PdfDocumentEncryptedException) { warning = "文件已加密，未建立全文索引。"; }
            catch (FileNotFoundException) { warning = "本地 PDF 文件不存在。"; }
            catch (Exception ex) when (ex is not (OperationCanceledException or SqliteException or OutOfMemoryException))
            {
                // Do not send file paths or document text to the web view or logs.
                warning = $"无法读取 PDF 正文（{ex.GetType().Name}）。";
            }
            ct.ThrowIfCancellationRequested();
            var updated = Write(sql => sql.Run("UPDATE papers SET indexState=@1,indexError=@2 WHERE id=@0",
                id, warning == "" ? "indexed" : "failed", warning));
            if (updated > 0) onIndexed(id);
        }
    }

    private string IndexPdf(string id, CancellationToken ct)
    {
        var path = ManagedPath(id);
        RejectReparse(path);
        using var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        using var pdf = PdfDocument.Open(input, new ParsingOptions { SkipMissingFonts = true, UseLenientParsing = true });
        if (pdf.NumberOfPages < 1) return "PDF 中没有页面。";
        var title = NormalizePage(pdf.Information.Title ?? "");
        var authors = NormalizePage(pdf.Information.Author ?? "");
        if (title.Length is < 3 or > 1024 || Regex.IsMatch(title, @"(?i)^(?:untitled\b|microsoft\s+(?:word|powerpoint)\b|document\d*$|.*\.(?:tex|docx?|pdf|dvi)$)"))
            title = "";
        if (authors.Length > 16_384 || Regex.IsMatch(authors, @"(?i)^(?:unknown|user|author|anonymous|administrator|admin)$"))
            authors = "";

        // Resume from the last committed page if indexing was interrupted by shutdown.
        int resume = Read(sql => sql.Number("SELECT coalesce(max(page),0) FROM body WHERE paperId=@0", id));
        var batch = new List<(int number, string text)>(8);
        int skipped = 0;
        int chars = 0;
        for (int i = resume + 1; i <= pdf.NumberOfPages; ++i)
        {
            ct.ThrowIfCancellationRequested();
            string text = "", raw = "";
            Page? page = null;
            try
            {
                page = pdf.GetPage(i);
                raw = ContentOrderTextExtractor.GetText(page, true);
                text = NormalizePage(raw);
            }
            catch (Exception ex) when (ex is not (OperationCanceledException or OutOfMemoryException))
            {
                // Preserve searchable pages when one page is damaged or has no usable embedded fonts.
                skipped++;
            }
            if (i == 1)
            {
                if (title == "" && page != null)
                {
                    try { title = GuessTitle(page); }
                    catch (Exception ex) when (ex is not (OperationCanceledException or OutOfMemoryException)) { title = ""; }
                }
                string lead = text[..Math.Min(text.Length, 5000)];
                string doi = FindDoi.Match(lead).Value.TrimEnd('.', ',', ';', ':');
                string arxiv = FindArxiv.Match(lead).Groups[1].Value;
                if (doi.Length > 2048) doi = "";
                string summary;
                try { summary = NormalizePage(FindSummary.Match(raw[..Math.Min(raw.Length, 16_384)]).Groups[1].Value); }
                catch (RegexMatchTimeoutException) { summary = ""; }
                Write(sql =>
                {
                    ApplyMetadata(sql, id, pdf.NumberOfPages, title, authors, doi, arxiv, summary);
                    return true;
                });
            }
            batch.Add((i, text));
            chars += text.Length;
            if (batch.Count >= 8 || chars > 48_000 || i == pdf.NumberOfPages)
            {
                ct.ThrowIfCancellationRequested();
                bool exists = Write(sql =>
                {
                    if (sql.Text("SELECT id FROM papers WHERE id=@0", id) == null) return false;
                    foreach (var (number, body) in batch)
                        sql.Run("INSERT INTO body(paperId,page,text) VALUES(@0,@1,@2)", id, number, body);
                    return true;
                });
                if (!exists) return "";
                batch.Clear();
                chars = 0;
            }
        }
        if (skipped > 0) return $"有 {skipped} 页正文无法读取，其余页面仍可检索。";
        if (!Read(sql => sql.Number("SELECT EXISTS(SELECT 1 FROM body WHERE paperId=@0 AND text<>'')", id) != 0))
            return "未检测到可检索文字，可能是扫描件。";
        return "";
    }

    private List<Hit> Search(string raw)
    {
        var term = NormalizePage(raw);
        if (term.Length == 0) return [];
        // Quote all user input as one literal FTS phrase, including quotes and operators.
        // SQLite's trigram tokenizer cannot represent one- and two-character searches.
        // A bounded substring query also covers short Chinese terms and literal '%', '_'.
        var longTerm = term.EnumerateRunes().Take(3).Count() == 3;
        const string longSql = """
            WITH best AS (
                SELECT b.rowid AS loc, min(body_fts.rank) AS score
                  FROM body_fts JOIN body b ON b.rowid=body_fts.rowid
                  WHERE body_fts MATCH @0 GROUP BY b.paperId
            )
            SELECT b.paperId,b.page,b.text FROM best
            JOIN body b ON b.rowid=best.loc JOIN papers p ON p.id=b.paperId
            WHERE p.deletedAt='' ORDER BY score, p.addedAt DESC
            """;
        // Long phrases over very repetitive pages produce many posting lists.
        // Use two inexpensive, mandatory trigrams and verify the whole exact phrase
        // in the candidate rows. Restrict this path to ASCII to preserve Unicode folding.
        const string phraseSql = """
            WITH best AS (
                SELECT b.rowid AS loc, min(b.page) AS score
                  FROM body_fts JOIN body b ON b.rowid=body_fts.rowid
                  WHERE body_fts MATCH @0 AND b.text LIKE @1 ESCAPE '\' GROUP BY b.paperId
            )
            SELECT b.paperId,b.page,b.text FROM best
            JOIN body b ON b.rowid=best.loc JOIN papers p ON p.id=b.paperId
            WHERE p.deletedAt='' ORDER BY score, p.addedAt DESC
            """;
        const string shortSql = """
            SELECT p.id,b.page,b.text FROM papers p
            JOIN body b ON b.rowid=(
                SELECT x.rowid FROM body x WHERE x.paperId=p.id AND x.text LIKE @0 ESCAPE '\'
                ORDER BY x.page LIMIT 1
            )
            WHERE p.deletedAt='' ORDER BY p.addedAt DESC
            """;
        static string Quote(string input) => "\"" + input.Replace("\"", "\"\"") + "\"";
        string Literal() => "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
        bool phrase = term.Length >= 10 && term.All(char.IsAscii);
        object[] args = phrase ? [Quote(term[..3]) + " AND " + Quote(term[^3..]), Literal()] :
            longTerm ? [Quote(term)] : [Literal()];
        return Read(sql => sql.List(phrase ? phraseSql : longTerm ? longSql : shortSql, r =>
        {
            string body = r.GetString(2);
            int index = Math.Max(0, body.IndexOf(term, StringComparison.OrdinalIgnoreCase));
            int start = Math.Max(0, index - 50), end = Math.Min(body.Length, index + term.Length + 80);
            if (start > 0 && char.IsLowSurrogate(body[start])) --start;
            if (end < body.Length && char.IsLowSurrogate(body[end])) ++end;
            return new Hit(r.GetString(0), r.GetInt32(1),
                (start > 0 ? "…" : "") + body[start..end] + (end < body.Length ? "…" : ""));
        }, args));
    }
}
