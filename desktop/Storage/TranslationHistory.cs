using System.Text.Json;

namespace PaperLume;
public sealed partial class LibraryStore
{
    // Full text is only loaded when opening a history item. Clearing the translation
    // cache or purging a paper also removes its history by foreign key cascade.
    private const string TranslationHistorySchema = """
        CREATE TABLE IF NOT EXISTS translation_history (
          paperId TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
          cacheKey TEXT NOT NULL REFERENCES translations(key) ON DELETE CASCADE,
          page INTEGER NOT NULL, source TEXT NOT NULL, target TEXT NOT NULL, model TEXT NOT NULL,
          kind TEXT NOT NULL, createdAt TEXT NOT NULL, effort TEXT NOT NULL DEFAULT '', PRIMARY KEY(paperId,cacheKey,page)
        );
        CREATE INDEX IF NOT EXISTS by_translation_time ON translation_history(paperId,createdAt DESC);
        CREATE INDEX IF NOT EXISTS by_translation_page ON translation_history(paperId,page,kind,target);
        """;
    internal void Remember(string key,JsonElement args,string effort="")
    {
        if(!args.TryGetProperty("paperId",out _))return;
        var id=Id(args,"paperId");
        int page=Int(args,"page",1);
        Write(sql=>sql.Run("""
          INSERT INTO translation_history(paperId,cacheKey,page,source,target,model,kind,createdAt,effort)
          SELECT @0,@1,@2,@3,@4,@5,@6,@7,@8
          WHERE EXISTS(SELECT 1 FROM papers WHERE id=@0) AND EXISTS(SELECT 1 FROM translations WHERE key=@1)
          ON CONFLICT (paperId,cacheKey,page) DO UPDATE SET createdAt=excluded.createdAt, effort=excluded.effort,
             kind=CASE WHEN excluded.kind='page' THEN 'page' ELSE translation_history.kind END
          """,id,key,page,Str(args,"text",18000),Str(args,"target",64),Str(args,"model",120),
             Str(args,"kind",20)=="page"?"page":"excerpt",Now(),effort));
    }
    internal string? CachedPage(string paper,int page,string key)=>Read(s=>s.Text("""
        SELECT t.text FROM translation_history h JOIN translations t ON h.cacheKey=t.key
          JOIN papers p ON p.id=h.paperId AND p.deletedAt=''
          WHERE h.paperId=@0 AND h.page=@1 AND h.cacheKey=@2 AND h.kind='page'
        """,paper,page,key));

    // A reading aid only. The translator and its cache-only API still require
    // the exact model, prompt, glossary and effort. A different edition, page,
    // passage or language must never be displayed as this page's translation.
    internal object? ReadingPage(string paper,int page,string source,string target,string key)=>Read(s=>s.List("""
        SELECT t.text,h.model,h.effort,h.cacheKey=@4
          FROM translation_history h JOIN translations t ON h.cacheKey=t.key
          JOIN papers p ON p.id=h.paperId AND p.deletedAt=''
          WHERE h.paperId=@0 AND h.page=@1 AND h.source=@2 AND h.target=@3 AND h.kind='page'
          ORDER BY h.cacheKey=@4 DESC,h.createdAt DESC,h.rowid DESC LIMIT 1
        """, r=>new {text=r.GetString(0),model=r.GetString(1),effort=r.GetString(2),exact=r.GetInt64(3)==1},
        paper,page,source,target,key).SingleOrDefault());

    private object History(JsonElement args)
    {
        var id=Id(args,"paperId");
        return Read(sql=>sql.List("""
          SELECT rowid,page,substr(source,1,130),target,model,kind,createdAt,effort
          FROM translation_history WHERE paperId=@0 ORDER BY createdAt DESC LIMIT 500
          """,r=>new{id=r.GetInt64(0),page=r.GetInt32(1),preview=r.GetString(2),target=r.GetString(3),
                    model=r.GetString(4),kind=r.GetString(5),date=r.GetString(6),effort=r.GetString(7)},id));
    }
    private object TranslationPair(JsonElement args)
    {
        var id=Id(args,"paperId");
        var itemId=Required(args,"id").GetInt64();
        return Read(sql=>sql.List("""
          SELECT h.page,h.source,h.target,h.model,h.kind,t.text,h.effort
          FROM translation_history h JOIN translations t ON h.cacheKey=t.key
          WHERE h.paperId=@0 AND h.rowid=@1
          """, r=>new{page=r.GetInt32(0),text=r.GetString(1),target=r.GetString(2),model=r.GetString(3),kind=r.GetString(4),output=r.GetString(5),effort=r.GetString(6)},
          id,itemId).SingleOrDefault()??throw new InvalidOperationException("这条译文已清除。"));
    }
}
