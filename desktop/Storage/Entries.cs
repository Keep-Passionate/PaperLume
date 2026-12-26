using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace PaperLume;

public sealed partial class LibraryStore
{
    private sealed record Paper(
        string id, string title, string authors, string year, string venue, string doi,
        string arxiv, string @abstract, string[] tags, string[] collections, int pages,
        bool hasPdf, bool starred, string status, int page, string addedAt,
        string openedAt, string deletedAt,int resourceCount);

    private sealed record Group(string id, string name, string color);

    public sealed record ImportResult(string id, string title, bool duplicate, string warning = "");

    // Retrieve the membership list in the same query, in insertion order. One snapshot
    // per library read also prevents exposing partially completed bulk updates.
    private const string PapersSql = """
        SELECT p.id,p.title,p.authors,p.year,p.venue,p.doi,p.arxiv,p.abstract,p.tags,
               (SELECT json_group_array(c.name) FROM membership m JOIN collections c ON c.id=m.collectionId
                WHERE m.paperId=p.id),p.pages,p.fingerprint IS NOT NULL,p.starred,p.status,
               p.page,p.addedAt,p.openedAt,p.deletedAt,
               (SELECT COUNT(*) FROM paper_resources a WHERE a.paper=p.id AND archived=0)
        FROM papers p
        """;

    private static Paper Content(SqliteDataReader r) => new(
        r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3),
        r.GetString(4), r.GetString(5), r.GetString(6), r.GetString(7),
        r.GetString(8) == "[]" ? [] : JsonSerializer.Deserialize<string[]>(r.GetString(8))!,
        r.GetString(9) == "[]" ? [] : JsonSerializer.Deserialize<string[]>(r.GetString(9))!,
        r.GetInt32(10), r.GetBoolean(11), r.GetBoolean(12), r.GetString(13), r.GetInt32(14),
        r.GetString(15), r.GetString(16), r.GetString(17),r.GetInt32(18));

    private static Paper Get(Session sql, string id) =>
        sql.List(PapersSql + " WHERE p.id=@0", Content, id).SingleOrDefault()
        ?? throw new InvalidOperationException("未找到此文献。");

    private static object Library(Session sql) => Library(sql,Projects(sql));

    private static object Library(Session sql,List<ProjectInfo> projects) => new
    {
        projects,
        bookmarks = sql.List("""
            SELECT b.project,b.paper,b.page,b.opened FROM lab_bookmarks b
            JOIN papers p ON p.id=b.paper WHERE p.deletedAt=''
            """,r=>new{project=r.GetString(0),paper=r.GetString(1),page=r.GetInt32(2),opened=r.GetString(3)}),
        papers = sql.List(PapersSql + " ORDER BY p.addedAt DESC", Content),
        collections = sql.List("SELECT id,name,color FROM collections ORDER BY rowid",
            r => new Group(r.GetString(0), r.GetString(1), r.GetString(2))),
        settings = sql.List("""
            SELECT key,value FROM settings
            WHERE key NOT GLOB 'mind.*' AND key NOT GLOB 'draft.*' AND key NOT GLOB 'graph.*'
            """,
            r => KeyValuePair.Create(r.GetString(0), r.GetString(1))).ToDictionary()
    };

    private static string TitleKey(string title)
    {
        // Keep punctuation; ignoring '+' or '-' can collapse different technical terms.
        var normalized = title.Normalize(NormalizationForm.FormKC).ToLowerInvariant().TrimEnd('.');
        return Regex.Replace(normalized, @"\s+", " ").Trim();
    }

    private static string Doi(string text) =>
        Regex.Replace(text, @"(?i)^(?:doi\s*:\s*|https?://(?:dx\.)?doi\.org/)", "").Trim();

    private static string Arxiv(string text)
    {
        var id = Regex.Replace(text, @"(?i)^(?:arxiv\s*:\s*|https?://(?:www\.)?arxiv\.org/(?:pdf|abs)/)", "");
        return Regex.Replace(id, @"(?i)(?:v\d+)?(?:\.pdf)?/?$", "").Trim();
    }

    private static string? Match(Session sql, string title, string doi, string arxiv, string year, string authors)
    {
        // Resolve identifiers independently, including items in the trash. Never select
        // an arbitrary copy or use a title as a tie-breaker for conflicting identifiers.
        var identifiers = new HashSet<string>(StringComparer.Ordinal);
        if (doi.Length > 0)
            identifiers.UnionWith(sql.List("SELECT id FROM papers WHERE doi<>'' AND doi=@0 COLLATE NOCASE LIMIT 2",
                row => row.GetString(0), doi));
        if (arxiv.Length > 0)
            identifiers.UnionWith(sql.List("SELECT id FROM papers WHERE arxiv<>'' AND arxiv=@0 COLLATE NOCASE LIMIT 2",
                row => row.GetString(0), arxiv));
        if (identifiers.Count > 1)
            throw new InvalidOperationException("DOI 或 arXiv 编号指向多个库内条目。请核对标识，未自动合并或覆盖。");
        if (identifiers.Count == 1)
        {
            var prior = Get(sql, identifiers.Single());
            static bool Conflict(string a, string b) => a != "" && b != "" && !a.Equals(b, StringComparison.OrdinalIgnoreCase);
            if (Conflict(doi, prior.doi) || Conflict(arxiv, prior.arxiv))
                throw new InvalidOperationException("DOI 与 arXiv 编号的组合和库内记录不一致。请核对标识，未自动合并或覆盖。");
            return prior.id;
        }

        // Identical titles are weaker evidence. Ignore conflicting identifiers or years;
        // never make a title-only decision between multiple ambiguous candidates.
        var key = TitleKey(title);
        if (key.Length == 0) return null;
        var candidates = sql.List("""
            SELECT id FROM papers WHERE titleKey=@0 AND autoTitle=0
              AND (@1='' OR doi='' OR doi=@1 COLLATE NOCASE)
              AND (@2='' OR arxiv='' OR arxiv=@2 COLLATE NOCASE)
              AND (@3='' OR year='' OR year=@3)
              AND (@4='' OR authors='' OR authors=@4 COLLATE NOCASE)
            LIMIT 2
            """, r => r.GetString(0), key, doi, arxiv, year, authors);
        return candidates.Count == 1 ? candidates[0] : null;
    }

    private static ImportResult AddEntry(Session sql, JsonElement entry)
    {
        var title = Str(entry, "title", 16_384);
        var authors = Str(entry, "authors", 64_000);
        var year = Str(entry, "year", 64);
        var venue = Str(entry, "venue");
        var doi = Doi(Str(entry, "doi"));
        var arxiv = Arxiv(Str(entry, "arxiv"));
        var summary = Str(entry, "abstract", 256_000);
        var tags = Strings(entry, "tags");
        if (title.Length == 0)
            title = doi.Length != 0 ? doi : arxiv.Length != 0 ? arxiv : throw new ArgumentException("请填写论文标题或文献标识。");
        var existing = Match(sql, title, doi, arxiv, year, authors);
        var id = existing ?? NewId();
        var warning = "";
        if (existing != null)
        {
            var old = Get(sql, id);
            if (old.deletedAt != "") warning = "已从回收站恢复同一文献。";
            if (old.title.Length > 0 && old.title != old.doi && old.title != old.arxiv) title = old.title;
            if (old.authors.Length > 0) authors = old.authors;
            if (old.year.Length > 0) year = old.year;
            if (old.venue.Length > 0) venue = old.venue;
            if (old.doi.Length > 0) doi = old.doi;
            if (old.arxiv.Length > 0) arxiv = old.arxiv;
            if (old.@abstract.Length > 0) summary = old.@abstract;
            tags = old.tags.Union(tags, StringComparer.OrdinalIgnoreCase).ToArray();
        }

        sql.Run("""
            INSERT INTO papers(id,title,titleKey,authors,year,venue,doi,arxiv,abstract,tags,addedAt)
            VALUES(@0,@1,@2,@3,@4,@5,@6,@7,@8,@9,@10)
            ON CONFLICT(id) DO UPDATE SET
                title=excluded.title,titleKey=excluded.titleKey,authors=excluded.authors,
                year=excluded.year,venue=excluded.venue,doi=excluded.doi,arxiv=excluded.arxiv,
                abstract=excluded.abstract,tags=excluded.tags,deletedAt=''
            """, id, title, TitleKey(title), authors, year, venue, doi, arxiv, summary,
            JsonSerializer.Serialize(tags), Now());
        AddToCollections(sql, id, Strings(entry, "collections"));
        foreach (string comment in Strings(entry, "notes", 256_000))
        {
            sql.Run("""
                INSERT INTO notes(id,paperId,page,text,comment,color,rects,createdAt)
                SELECT @0,@1,1,'',@2,'#F8D573','[]',@3
                WHERE NOT EXISTS (SELECT 1 FROM notes WHERE paperId=@1 AND comment=@2)
                """, NewId(), id, comment, Now());
        }
        return new ImportResult(id, title, existing != null, warning);
    }

    private static Paper Update(Session sql, string id, JsonElement patch,string project="")
    {
        if (patch.ValueKind != JsonValueKind.Object) throw new ArgumentException("文献更新格式无效。");
        bool Has(string key) => patch.TryGetProperty(key, out _);

        // Page changes are frequent. Avoid serializing tags and rewriting the metadata
        // indexes when only reading progress has changed.
        var changes = new List<string>();
        var args = new List<object?> { id };
        void Set(string field, object value)
        {
            changes.Add($"{field}=@{args.Count}");
            args.Add(value);
        }
        if (Has("title"))
        {
            var title = Str(patch, "title", 16_384);
            if (title.Length == 0) throw new ArgumentException("论文标题不能为空。");
            Set("title", title);
            Set("titleKey", TitleKey(title));
            Set("autoTitle", 0);
        }
        if (Has("authors")) Set("authors", Str(patch, "authors", 64_000));
        if (Has("year")) Set("year", Str(patch, "year", 64));
        if (Has("venue")) Set("venue", Str(patch, "venue"));
        if (Has("doi")) Set("doi", Doi(Str(patch, "doi")));
        if (Has("arxiv")) Set("arxiv", Arxiv(Str(patch, "arxiv")));
        if (Has("abstract")) Set("abstract", Str(patch, "abstract", 256_000));
        if (Has("tags")) Set("tags", JsonSerializer.Serialize(Strings(patch, "tags")));
        if (Has("starred")) Set("starred", patch.GetProperty("starred").GetBoolean());
        if (Has("status"))
        {
            var status = Str(patch, "status");
            if (status is not ("unread" or "reading" or "read")) throw new ArgumentException("阅读状态无效。");
            Set("status", status);
        }
        if (Has("openedAt"))
        {
            var date = Str(patch, "openedAt", 64);
            if (date != "" && !DateTimeOffset.TryParse(date, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _))
                throw new ArgumentException("最近阅读时间无效。");
            Set("openedAt", date);
        }
        if (Has("pages")) Set("pages", Int(patch, "pages", 0, 0));
        if (Has("page")) Set("page", Int(patch, "page", 1));
        if (changes.Count != 0)
            Expect(sql.Run($"UPDATE papers SET {string.Join(",", changes)} WHERE id=@0", args.ToArray()), "未找到此文献。");
        if (Has("collections"))
        {
            var names = Strings(patch, "collections");
            sql.Run("DELETE FROM membership WHERE paperId=@0", id);
            AddToCollections(sql, id, names);
        }
        var result=Get(sql,id);
        if(project!=""&&(Has("page")||Has("openedAt"))){
            RequirePaper(sql,Slug(project),id);
            if(!result.hasPdf||result.page<1||result.pages>0&&result.page>result.pages)
                throw new ArgumentException("项目书签需要有效 PDF 页码。");
            if(result.openedAt=="")throw new ArgumentException("项目书签需要打开时间。");
            sql.Run("""
                INSERT INTO lab_bookmarks(project,paper,page,opened) VALUES(@0,@1,@2,@3)
                ON CONFLICT(project,paper) DO UPDATE SET page=excluded.page,opened=excluded.opened
                """,project,id,result.page,result.openedAt);
        }
        return result;
    }

    private static Group Collection(Session sql, JsonElement args)
    {
        var name = Str(args, "name", 512);
        if (name.Length == 0) throw new ArgumentException("请填写分类名称。");
        var id = Str(args, "id", 32);
        var color = Color(args, "#7A75D8");
        var existing = sql.Text("SELECT id FROM collections WHERE name=@0", name);
        if (existing != null && existing != id) throw new ArgumentException("已有同名分类。");
        if (id == "")
        {
            id = NewId();
            sql.Run("INSERT INTO collections VALUES(@0,@1,@2)", id, name, color);
        }
        else
            Expect(sql.Run("UPDATE collections SET name=@1,color=@2 WHERE id=@0", id, name, color), "未找到此分类。");
        return new Group(id, name, color);
    }

    private static void AddToCollections(Session sql, string id, IEnumerable<string> names)
    {
        foreach (var name in names)
        {
            var cid = sql.Text("SELECT id FROM collections WHERE name=@0", name);
            if (cid == null)
            {
                cid = NewId();
                sql.Run("INSERT INTO collections VALUES(@0,@1,@2)", cid, name, "#7A75D8");
            }
            sql.Run("INSERT OR IGNORE INTO membership VALUES(@0,@1)", id, cid);
        }
    }
}
