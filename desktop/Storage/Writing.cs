using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    const string WritingSchema = """
        CREATE TABLE IF NOT EXISTS writing_drafts(
          id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL,
          updated TEXT NOT NULL, revision INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS writing_versions(
          id TEXT PRIMARY KEY, draft TEXT NOT NULL REFERENCES writing_drafts(id) ON DELETE CASCADE,
          content TEXT NOT NULL, saved TEXT NOT NULL, revision INTEGER NOT NULL, label TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS versions_by_draft ON writing_versions(draft,revision DESC);
        CREATE TABLE IF NOT EXISTS writing_answers(
          draft TEXT NOT NULL REFERENCES writing_drafts(id) ON DELETE CASCADE,
          hash TEXT NOT NULL, answer TEXT NOT NULL, saved TEXT NOT NULL, PRIMARY KEY(draft,hash)
        );
        """;

    static object Writing(Session s, string op, JsonElement a)
    {
        // Fetch one consistent revision in one trip. Opening a draft does
        // not need to load every archived title into the web view.
        if (op == "resumeDraft")
            return s.List("SELECT id,content,revision FROM writing_drafts WHERE archived=0 ORDER BY updated DESC,id DESC LIMIT 1",
                r => new {id=r.GetString(0),content=r.GetString(1),revision=r.GetInt32(2)});
        if (op == "drafts")
            return s.List("SELECT id,title,updated,revision,archived FROM writing_drafts ORDER BY updated DESC",
                r => new {id=r.GetString(0),title=r.GetString(1),updated=r.GetString(2),revision=r.GetInt32(3),archived=r.GetBoolean(4)});
        var id = Id(a);
        if (op == "draft")
            return s.List("SELECT content,revision FROM writing_drafts WHERE id=@0",
                r => new {content=r.GetString(0),revision=r.GetInt32(1)},id).SingleOrDefault()
                ?? throw new InvalidOperationException("已找不到这篇稿件。");
        if (op == "draftVersions")
            return s.List("SELECT id,label,saved,revision FROM writing_versions WHERE draft=@0 ORDER BY revision DESC",
                r => new {id=r.GetString(0),label=r.GetString(1),saved=r.GetString(2),revision=r.GetInt32(3)},id);
        if (op == "draftVersion")
            return s.Text("SELECT content FROM writing_versions WHERE draft=@0 AND id=@1",id,Id(a,"version"))
                ?? throw new InvalidOperationException("该历史版本已不在本地。");
        if (op == "archiveDraft")
            return Expect(s.Run("UPDATE writing_drafts SET archived=@1 WHERE id=@0",id,Required(a,"archived").GetBoolean()),"找不到稿件。");
        if (op != "saveDraft") throw new ArgumentException("不支持的写作操作。");

        var expected = Int(a,"revision",0,0);
        var current = s.Number("SELECT COALESCE(MAX(revision),0) FROM writing_drafts WHERE id=@0",id);
        if (expected != current)
            throw new InvalidOperationException("这篇稿件已在另一处更新。当前编辑仍保留在窗口中，请先复制，再重新打开。");
        var content = Str(a,"content",3_000_000,false);
        using var parsed = JsonDocument.Parse(content);
        var title = Str(parsed.RootElement,"title",260);
        if (Required(parsed.RootElement,"sections").ValueKind!=JsonValueKind.Array)
            throw new ArgumentException("请检查章节结构。");
        if (SensitiveText.Detected(content))
            throw new ArgumentException("检测到疑似凭据。请移除后再保存稿件。");
        var now = Now();
        if (current > 0)
        {
            // Save a copy immediately before applying a suggestion or restoring a
            // revision. Typing also gets a checkpoint, at most once per ten minutes.
            var label = Str(a,"checkpoint",80);
            bool checkpoint = label.Length > 0;
            if (label.Length == 0) label = "自动快照";
            var saved = s.Run("""
                INSERT INTO writing_versions(id,draft,content,saved,revision,label)
                SELECT @0,id,content,@1,revision,@2 FROM writing_drafts
                WHERE id=@3 AND content<>@4 AND (@5 OR NOT EXISTS(
                  SELECT 1 FROM writing_versions WHERE draft=@3 AND saved>@6))
                """,NewId(),now,label,id,content,checkpoint,DateTime.UtcNow.AddMinutes(-10).ToString("O"));
            if (saved>0)
                s.Run("DELETE FROM writing_versions WHERE draft=@0 AND id NOT IN (SELECT id FROM writing_versions WHERE draft=@0 ORDER BY revision DESC LIMIT 30)",id);
        }
        s.Run("""
            INSERT INTO writing_drafts(id,title,content,updated,revision) VALUES(@0,@1,@2,@3,@4)
            ON CONFLICT(id) DO UPDATE SET title=excluded.title,content=excluded.content,
              updated=excluded.updated,revision=excluded.revision
            """,id,title.Length==0?"未命名稿件":title,content,now,current+1);
        return new {revision=current+1,updated=now};
    }

    internal string? FindAnswer(string id,string hash) =>
        Read(s=>s.Text("SELECT answer FROM writing_answers WHERE draft=@0 AND hash=@1",ValidId(id),hash));

    internal void RememberAnswer(string id,string hash,string answer) => Write(s=>{
        s.Run("INSERT OR REPLACE INTO writing_answers VALUES(@0,@1,@2,@3)",ValidId(id),hash,answer,Now());
        return s.Run("DELETE FROM writing_answers WHERE draft=@0 AND hash NOT IN (SELECT hash FROM writing_answers WHERE draft=@0 ORDER BY saved DESC LIMIT 20)",id);
    });
}
