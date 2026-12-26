using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace PaperLume;

/// <summary>
/// Each operation owns a pooled connection and transaction. WAL readers keep a stable
/// snapshot while the indexer commits short batches. No PDF parsing runs under a DB lock.
/// </summary>
public sealed partial class LibraryStore : IDisposable
{
    private readonly string _db, _pdfDir, _connectionString;
    private readonly object _writer = new(), _purgeGate = new();
    private volatile bool _disposed;

    public LibraryStore(string root, bool maintenance = true)
    {
        root = Path.GetFullPath(root);
        _pdfDir = Directory.CreateDirectory(Path.Combine(root, "papers")).FullName;
        RejectReparse(_pdfDir);
        _db = Path.Combine(root, "library.sqlite3");
        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = _db,
            ForeignKeys = true,
            Pooling = true,
            DefaultTimeout = 5,
        }.ToString();
        using var db = Open();
        using (var pragma = db.CreateCommand())
        {
            pragma.CommandText = "PRAGMA journal_mode=WAL";
            if (!string.Equals(pragma.ExecuteScalar()?.ToString(), "wal", StringComparison.OrdinalIgnoreCase))
                throw new IOException("请选择支持 SQLite WAL 的本地磁盘。");
        }
        using var tx = db.BeginTransaction();
        var sql = new Session(db, tx);
        var version = sql.Number("PRAGMA user_version");
        if (version > 1)
            throw new InvalidOperationException("此文献库来自更高版本的 PaperLume，请升级后再打开。");
        if (version == 0)
            sql.Run(Schema);
        sql.Run(TranslationHistorySchema);
        sql.Run(WritingSchema);
        bool firstBookmark=sql.Number("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='lab_bookmarks'")==0;
        sql.Run(WorkspaceSchema);
        sql.Run(ResourceSchema);
        if(firstBookmark)sql.Run("""
            INSERT OR IGNORE INTO lab_bookmarks(project,paper,page,opened)
            SELECT l.project,l.paper,MAX(1,p.page),p.openedAt FROM lab_papers l JOIN papers p ON p.id=l.paper
            WHERE p.openedAt<>'' AND p.deletedAt=''
            """);
        if(sql.Number("SELECT count(*) FROM pragma_table_info('lab_records') WHERE name='local_only'")==0)
            sql.Run("ALTER TABLE lab_records ADD COLUMN local_only INTEGER NOT NULL DEFAULT 0");
        if(sql.Number("SELECT count(*) FROM pragma_table_info('lab_records') WHERE name='prior'")==0)
            sql.Run("ALTER TABLE lab_records ADD COLUMN prior TEXT NOT NULL DEFAULT ''");
        bool firstArrivals=sql.Number("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='lab_arrivals'")==0;
        sql.Run(ArrivalSchema);
        if(firstArrivals)RestoreArrivals(sql);
        if (sql.Number("SELECT count(*) FROM pragma_table_info('translation_history') WHERE name='effort'") == 0)
            sql.Run("ALTER TABLE translation_history ADD COLUMN effort TEXT NOT NULL DEFAULT ''");
        tx.Commit();
        if (maintenance) CleanPurged();
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        using var db = new SqliteConnection(_connectionString);
        SqliteConnection.ClearPool(db);
    }

    private SqliteConnection Open()
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        var db = new SqliteConnection(_connectionString);
        try
        {
            db.Open();
            return db;
        }
        catch { db.Dispose(); throw; }
    }

    private T Read<T>(Func<Session, T> run) => Use(run, false);
    private T Write<T>(Func<Session, T> run)
    {
        lock (_writer) return Use(run, true);
    }

    private T Use<T>(Func<Session, T> run, bool write)
    {
        using var db = Open();
        using var tx = db.BeginTransaction(deferred: !write);
        var result = run(new Session(db, tx));
        tx.Commit();
        return result;
    }

    private sealed class Session(SqliteConnection db, SqliteTransaction tx)
    {
        private SqliteCommand Create(string sql, object?[] args)
        {
            var cmd = db.CreateCommand();
            cmd.CommandText = sql;
            cmd.Transaction = tx;
            for (int i = 0; i < args.Length; ++i)
                cmd.Parameters.AddWithValue($"@{i}", args[i] ?? DBNull.Value);
            return cmd;
        }

        public int Run(string sql, params object?[] args)
        {
            using var cmd = Create(sql, args);
            return cmd.ExecuteNonQuery();
        }

        public List<T> List<T>(string sql, Func<SqliteDataReader, T> map, params object?[] args)
        {
            using var cmd = Create(sql, args);
            using var reader = cmd.ExecuteReader();
            var rows = new List<T>();
            while (reader.Read()) rows.Add(map(reader));
            return rows;
        }

        public string? Text(string sql, params object?[] args)
        {
            using var cmd = Create(sql, args);
            return cmd.ExecuteScalar() as string;
        }

        public int Number(string sql, params object?[] args)
        {
            using var cmd = Create(sql, args);
            return Convert.ToInt32(cmd.ExecuteScalar(), CultureInfo.InvariantCulture);
        }
    }

    private const string Schema = """
        CREATE TABLE papers (
            id TEXT PRIMARY KEY, title TEXT NOT NULL, titleKey TEXT NOT NULL,
            authors TEXT NOT NULL DEFAULT '', year TEXT NOT NULL DEFAULT '',
            venue TEXT NOT NULL DEFAULT '', doi TEXT NOT NULL DEFAULT '',
            arxiv TEXT NOT NULL DEFAULT '', abstract TEXT NOT NULL DEFAULT '',
            tags TEXT NOT NULL DEFAULT '[]', pages INTEGER NOT NULL DEFAULT 0,
            starred INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'unread',
            page INTEGER NOT NULL DEFAULT 1, addedAt TEXT NOT NULL,
            openedAt TEXT NOT NULL DEFAULT '', deletedAt TEXT NOT NULL DEFAULT '',
            fingerprint TEXT UNIQUE, autoTitle INTEGER NOT NULL DEFAULT 0,
            indexState TEXT NOT NULL DEFAULT 'none', indexError TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX by_added ON papers(addedAt DESC);
        CREATE INDEX by_title ON papers(titleKey);
        CREATE INDEX by_doi ON papers(doi COLLATE NOCASE) WHERE doi <> '';
        CREATE INDEX by_arxiv ON papers(arxiv COLLATE NOCASE) WHERE arxiv <> '';
        CREATE INDEX by_index ON papers(indexState, addedAt);

        CREATE TABLE collections (
            id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, color TEXT NOT NULL
        );
        CREATE TABLE membership (
            paperId TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            collectionId TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
            PRIMARY KEY(paperId, collectionId)
        );
        CREATE INDEX by_collection ON membership(collectionId);

        CREATE TABLE notes (
            id TEXT PRIMARY KEY, paperId TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            page INTEGER NOT NULL, text TEXT NOT NULL, comment TEXT NOT NULL,
            color TEXT NOT NULL, rects TEXT NOT NULL, createdAt TEXT NOT NULL
        );
        CREATE INDEX by_paper_page ON notes(paperId, page, createdAt);
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE file_cleanup (id TEXT PRIMARY KEY);
        CREATE TABLE translations (key TEXT PRIMARY KEY, text TEXT NOT NULL);

        CREATE TABLE body (
            rowid INTEGER PRIMARY KEY,
            paperId TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            page INTEGER NOT NULL, text TEXT NOT NULL, UNIQUE(paperId, page)
        );
        CREATE VIRTUAL TABLE body_fts USING fts5(text, content='body', content_rowid='rowid', tokenize='trigram');
        CREATE TRIGGER body_add AFTER INSERT ON body BEGIN
            INSERT INTO body_fts(rowid, text) VALUES(new.rowid, new.text);
        END;
        CREATE TRIGGER body_remove AFTER DELETE ON body BEGIN
            INSERT INTO body_fts(body_fts, rowid, text) VALUES('delete', old.rowid, old.text);
        END;
        PRAGMA user_version = 1;
        """;

    public object Handle(string op, JsonElement args) => op switch
    {
        "library" => Read(Library),
        "workspace" => Workspace(args, external:false),
        "resumeDraft" or "drafts" or "draft" or "draftVersions" or "draftVersion" => Read(s=>Writing(s,op,args)),
        "saveDraft" or "archiveDraft" => Write(s=>Writing(s,op,args)),
        "update" => Write(sql => Update(sql, Id(args), Required(args, "patch"), Str(args,"project",48))),
        "addEntry" => Write(sql => AddEntry(sql, Required(args, "entry"))),
        "trash" or "restore" or "purge" => ChangeTrash(op, Strings(args, "ids", 32)),
        "collection" => Write(sql => Collection(sql, args)),
        "removeCollection" => Write(sql => Expect(sql.Run("DELETE FROM collections WHERE id=@0", Id(args)), "未找到此分类。")),
        "notes" => Read(sql => Notes(sql, Str(args, "paperId", 32))),
        "saveNote" => Write(sql => SaveNote(sql, Required(args, "note"))),
        "removeNote" => Write(sql => Expect(sql.Run("DELETE FROM notes WHERE id=@0", Id(args)), "未找到此批注。")),
        "setting" => Write(sql => Setting(sql, args)),
        "translationHistory" => History(args),
        "translationPair" => TranslationPair(args),
        "getSetting" => Read(sql => sql.Text("SELECT value FROM settings WHERE key=@0", Str(args, "key", 128)) ?? ""),
        "search" => Search(Str(args, "query", 1024)),
        "clearTranslations" => Write(sql => { sql.Run("DELETE FROM translations"); return true; }),
        "stats" => Read(Stats),
        "reindex" => Write(sql => Reindex(sql, Id(args))),
        "indexErrors" => Read(sql => sql.List("SELECT id,indexError FROM papers WHERE indexState='failed' AND deletedAt=''",
            r => new { id = r.GetString(0), error = r.GetString(1) })),
        _ => throw new ArgumentException("不支持的文献库操作。")
    };

    private static bool Reindex(Session sql, string id)
    {
        var state = sql.Text("SELECT indexState FROM papers WHERE id=@0 AND fingerprint IS NOT NULL", id)
            ?? throw new InvalidOperationException("未找到对应的 PDF。");
        if (state == "pending") return true;
        sql.Run("DELETE FROM body WHERE paperId=@0", id);
        sql.Run("UPDATE papers SET indexState='pending',indexError='' WHERE id=@0", id);
        return true;
    }

    public string? GetTranslation(string key) =>
        Read(sql => sql.Text("SELECT text FROM translations WHERE key=@0", key));

    public void PutTranslation(string key, string text)
    {
        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(text))
            throw new ArgumentException("不能保存空译文。");
        // REPLACE would delete the old row and cascade into the other papers' history.
        Write(sql => sql.Run("INSERT INTO translations(key,text) VALUES(@0,@1) ON CONFLICT(key) DO UPDATE SET text=excluded.text", key, text));
    }

    private static bool Setting(Session sql, JsonElement args)
    {
        var key = Str(args, "key", 128);
        if (key.Length == 0 || Regex.IsMatch(key, "(?i)secret|password|api[_-]?key|access[_-]?token|^token$"))
            throw new ArgumentException("此设置项不能写入本地文献库。");
        var large = key.StartsWith("mind.", StringComparison.Ordinal)
            || key.StartsWith("draft.", StringComparison.Ordinal)
            || key.StartsWith("graph.", StringComparison.Ordinal);
        var value = Str(args, "value", large ? 2 * 1024 * 1024 : 256_000, trim: false);
        // A desktop edit and a connector import may be based on the same graph.
        // Compare the original bytes under the database write transaction.
        if(key is "graph.edges" or "graph.criteria" && args.TryGetProperty("expected",out _)){
            var expected=Str(args,"expected",2*1024*1024,trim:false);
            if((sql.Text("SELECT value FROM settings WHERE key=@0",key)??"")!=expected)return false;
        }
        sql.Run("INSERT OR REPLACE INTO settings VALUES (@0,@1)", key, value);
        return true;
    }

    private static object Stats(Session sql) => new
    {
        pending = sql.Number("SELECT count(*) FROM papers WHERE indexState='pending' AND deletedAt=''"),
        failed = sql.Number("SELECT count(*) FROM papers WHERE indexState='failed' AND deletedAt=''"),
        indexed = sql.Number("SELECT count(*) FROM papers WHERE indexState='indexed' AND deletedAt=''"),
        cleanupPending = sql.Number("SELECT count(*) FROM file_cleanup"),
        translations = sql.Number("SELECT count(*) FROM translations")
    };

    private static JsonElement Required(JsonElement args, string property)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(property, out var value))
            throw new ArgumentException($"缺少字段 {property}。");
        return value;
    }

    private static string Str(JsonElement args, string property, int max = 4096, bool trim = true)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(property, out var value)
            || value.ValueKind == JsonValueKind.Null) return "";
        if (value.ValueKind != JsonValueKind.String)
            throw new ArgumentException($"字段 {property} 需要文本。");
        return ValidText(value.GetString()!, max, trim);
    }

    private static string ValidText(string value, int max, bool trim = true)
    {
        value = value.Replace("\0", "");
        if (trim) value = value.Trim();
        if (value.Length > max)
            throw new ArgumentException($"文本过长，最多可输入 {max} 个字符。");
        return value;
    }

    private static string[] Strings(JsonElement args, string property, int max = 512)
    {
        if (!args.TryGetProperty(property, out var values)) return [];
        if (values.ValueKind != JsonValueKind.Array)
            throw new ArgumentException($"字段 {property} 需要列表。");
        return values.EnumerateArray()
            .Select(it => ValidText(it.GetString() ?? "", max))
            .Where(it => it.Length != 0)
            .Distinct(property == "notes" ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private static int Int(JsonElement args, string property, int fallback, int minimum = 1)
    {
        if (!args.TryGetProperty(property, out var it)) return fallback;
        if (!it.TryGetInt32(out var n) || n < minimum)
            throw new ArgumentException("页码无效。");
        return n;
    }

    private static string Color(JsonElement args, string fallback)
    {
        var value = Str(args, "color", 7);
        if (value.Length == 0) return fallback;
        if (!Regex.IsMatch(value, "^#[a-fA-F0-9]{6}$")) throw new ArgumentException("颜色格式无效。");
        return value;
    }

    private static string NewId() => Guid.NewGuid().ToString("N");
    private static string Id(JsonElement args, string field = "id") => ValidId(Str(args, field, 32));

    private static string ValidId(string id)
    {
        if (!Guid.TryParseExact(id, "N", out _)) throw new ArgumentException("文献库标识无效。");
        return id.ToLowerInvariant();
    }

    private static string Now() => DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture);

    private static bool Expect(int affected, string error) =>
        affected > 0 ? true : throw new InvalidOperationException(error);
}
