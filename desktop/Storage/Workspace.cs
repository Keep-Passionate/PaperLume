using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // Projects are an additional view over the same papers and manuscripts.
    // Moving a paper out of one project never changes another project or folder.
    private const string WorkspaceSchema = """
        CREATE TABLE IF NOT EXISTS lab_projects (
          slug TEXT PRIMARY KEY, title TEXT NOT NULL, focus TEXT NOT NULL DEFAULT '',
          style TEXT NOT NULL DEFAULT 'orbit', created TEXT NOT NULL, updated TEXT NOT NULL,
          repo TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '', prefix TEXT NOT NULL DEFAULT '',
          head TEXT NOT NULL DEFAULT '', synced TEXT NOT NULL DEFAULT '', files INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS lab_git_reference (
            project TEXT PRIMARY KEY REFERENCES lab_projects(slug),
            branch TEXT NOT NULL,prefix TEXT NOT NULL,head TEXT NOT NULL,synced TEXT NOT NULL,files INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS lab_git_base (
          project TEXT PRIMARY KEY REFERENCES lab_projects(slug),
          previous TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS lab_papers (
          project TEXT NOT NULL REFERENCES lab_projects(slug),
          paper TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
          added TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(project,paper)
        );
        CREATE INDEX IF NOT EXISTS lab_paper_project ON lab_papers(paper);
        CREATE TABLE IF NOT EXISTS lab_reading (
          project TEXT NOT NULL REFERENCES lab_projects(slug),
          paper TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
          revision INTEGER NOT NULL, question TEXT NOT NULL, why TEXT NOT NULL,
          caution TEXT NOT NULL, page INTEGER NOT NULL, excerpt TEXT NOT NULL,
          fingerprint TEXT, updated TEXT NOT NULL, PRIMARY KEY(project,paper,revision)
        );
        CREATE TABLE IF NOT EXISTS lab_bookmarks (
          project TEXT NOT NULL, paper TEXT NOT NULL, page INTEGER NOT NULL, opened TEXT NOT NULL,
          PRIMARY KEY(project,paper), FOREIGN KEY(project,paper) REFERENCES lab_papers(project,paper) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS lab_drafts (
          project TEXT NOT NULL REFERENCES lab_projects(slug),
          draft TEXT PRIMARY KEY REFERENCES writing_drafts(id) ON DELETE CASCADE,
          managed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS lab_records (
          id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES lab_projects(slug),
          kind TEXT NOT NULL, author TEXT NOT NULL, title TEXT NOT NULL,
          body TEXT NOT NULL, state TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
          parent TEXT NOT NULL DEFAULT '', paper TEXT NOT NULL DEFAULT '', page INTEGER NOT NULL DEFAULT 0,
          draft TEXT NOT NULL DEFAULT '', section TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
          quote TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,local_only INTEGER NOT NULL DEFAULT 0,prior TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS lab_records_recent ON lab_records(project,updated DESC);
        CREATE TABLE IF NOT EXISTS lab_sources (
          record TEXT PRIMARY KEY REFERENCES lab_records(id) ON DELETE CASCADE,
          revision INTEGER NOT NULL, role TEXT NOT NULL, excerpt TEXT NOT NULL, source_text TEXT NOT NULL, other_pages TEXT NOT NULL DEFAULT '[]'
        );
        CREATE INDEX IF NOT EXISTS lab_records_by_draft ON lab_records(project,draft,section);
        CREATE TABLE IF NOT EXISTS lab_rewrites (
          record TEXT PRIMARY KEY REFERENCES lab_records(id) ON DELETE CASCADE,
          choices TEXT NOT NULL, chosen INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS lab_routes (
          id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES lab_projects(slug),
          title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', author TEXT NOT NULL,
          created TEXT NOT NULL, updated TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS lab_routes_by_project ON lab_routes(project,archived,updated DESC);
        CREATE TABLE IF NOT EXISTS lab_stops (
          route TEXT NOT NULL REFERENCES lab_routes(id) ON DELETE CASCADE,
          position INTEGER NOT NULL, paper TEXT REFERENCES papers(id) ON DELETE SET NULL,
          page INTEGER NOT NULL, heading TEXT NOT NULL, question TEXT NOT NULL,
          completed TEXT NOT NULL DEFAULT '',
          PRIMARY KEY(route,position)
        );
        CREATE INDEX IF NOT EXISTS lab_stops_by_paper ON lab_stops(paper);
        CREATE TABLE IF NOT EXISTS lab_receipts (
          ticket TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES lab_projects(slug),
          digest TEXT NOT NULL, response TEXT NOT NULL, saved TEXT NOT NULL
        );
        """;

    static readonly JsonSerializerOptions DeskJson = new(JsonSerializerDefaults.Web) {
        Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping,MaxDepth=42
    };
    private static JsonElement JsonValueOf(object obj) => JsonSerializer.SerializeToElement(obj, DeskJson);
    private static string JsonText(object obj) => JsonSerializer.Serialize(obj, DeskJson);
    private static string Need(JsonElement a,string key,int max)
    {
        var value=Str(a,key,max);
        if(value.Length==0)throw new ArgumentException($"请填写 {key}。");
        return value;
    }
    private static bool Flag(JsonElement a,string key) =>
        a.TryGetProperty(key,out var it) && it.ValueKind==JsonValueKind.True;

    private static string Slug(string value)
    {
        if(!Regex.IsMatch(value,@"\A[a-z][a-z0-9_-]{0,47}\z",RegexOptions.CultureInvariant))
            throw new ArgumentException("项目短名需以小写英文字母开头，只能含字母、数字、下划线和短横线。");
        return value;
    }
    static string CheckProject(Session sql,JsonElement a)
    {
        var project=Slug(Str(a,"project",48));
        if(sql.Number("SELECT 1 FROM lab_projects WHERE slug=@0",project)!=1)
            throw new InvalidOperationException("未找到指定的科研项目。请先查看项目列表。");
        return project;
    }

    internal sealed record ProjectInfo(string Id,string Title,string Focus,string Style,string Repo,
        string Branch,string Prefix,string Head,string Synced,int Files,int Papers,int Drafts,int Tasks,int Notes,string PreviousHead);
    static List<ProjectInfo> Projects(Session s,bool external=false) => s.List("""
        SELECT slug,title,focus,style,repo,branch,prefix,head,synced,files,
         (SELECT COUNT(*) FROM lab_papers l JOIN papers p ON p.id=l.paper WHERE project=slug AND p.deletedAt=''),
         (SELECT COUNT(*) FROM lab_drafts l JOIN writing_drafts d ON d.id=l.draft WHERE project=slug AND d.archived=0),
         (SELECT COUNT(*) FROM lab_records WHERE project=slug AND (@0=0 OR local_only=0) AND state='open' AND kind IN ('task','question')),
         (SELECT COUNT(*) FROM lab_records WHERE project=slug AND (@0=0 OR local_only=0) AND state<>'archived' AND kind NOT IN ('task','question')),
         CASE WHEN @0=0 THEN COALESCE((SELECT previous FROM lab_git_base WHERE project=slug),'') ELSE '' END
        FROM lab_projects ORDER BY rowid
        """,r=>new ProjectInfo(r.GetString(0),r.GetString(1),r.GetString(2),r.GetString(3),r.GetString(4),
            r.GetString(5),r.GetString(6),r.GetString(7),r.GetString(8),r.GetInt32(9),
            r.GetInt32(10),r.GetInt32(11),r.GetInt32(12),r.GetInt32(13),r.GetString(14)),external);

    static ProjectInfo MainProject(Session s,string project)=>
        Projects(s).FirstOrDefault(p=>p.Id==Slug(project))??throw new InvalidOperationException("请先选择科研项目。");

    // A reference branch is local to the repository viewer. It neither changes
    // the workspace's branch nor surfaces in its MCP metadata.
    static ProjectInfo? Reference(Session s,ProjectInfo basis)=>s.List("""
        SELECT branch,prefix,head,synced,files FROM lab_git_reference WHERE project=@0
        """,r=>basis with {Branch=r.GetString(0),Prefix=r.GetString(1),Head=r.GetString(2),
             Synced=r.GetString(3),Files=r.GetInt32(4),PreviousHead=r.GetString(2)==basis.Head?"":basis.Head},
             basis.Id).SingleOrDefault();

    internal ProjectInfo WorkspaceProject(string project,bool comparison=false)=>Read(s=>{
        var main=MainProject(s,project);
        return comparison?(Reference(s,main)??throw new InvalidOperationException("请先选择对照分支。")):main;
    });

    internal ProjectInfo RememberReference(ProjectInfo basis,string branch,string prefix,string commit,int files,string previous)=>Write(s=>{
        var main=MainProject(s,basis.Id);
        if(main.Head==""||main.Head!=basis.Head||main.Repo!=basis.Repo||main.Branch!=basis.Branch||
            (Reference(s,main)?.Head??"")!=previous)
            throw new InvalidOperationException("同步期间项目或对照分支已更新，请重新打开后再试。");
        if(string.IsNullOrWhiteSpace(branch)||branch==main.Branch||branch.Length>150||SensitiveText.Detected(branch))
            throw new ArgumentException("请另选一个可读的分支。");
        ValidateSnapshot(prefix,commit,files);
        s.Run("""
            INSERT OR REPLACE INTO lab_git_reference(project,branch,prefix,head,synced,files)
            VALUES(@0,@1,@2,@3,@4,@5)
            """,main.Id,branch,prefix,commit,Now(),files);
        return Reference(s,main)!;
    });

    static void ValidateSnapshot(string prefix,string commit,int files)
    {
        if(!Regex.IsMatch(commit,@"\A[a-f0-9]{40}(?:[a-f0-9]{24})?\z")||files<0||
            prefix.Length>320||prefix.Contains('\\')||prefix.StartsWith('/')||
            prefix.Split('/').Any(x=>x is "." or "..")||prefix.Any(char.IsControl)||SensitiveText.Detected(prefix))
            throw new ArgumentException("请核对项目目录和提交。");
    }

    internal object RememberProjectRepository(string project, string repo, string branch, string prefix,
        string commit, int files, string? expectedHead=null) => Write(s=>{
        ValidateSnapshot(prefix,commit,files);
        var prior=Projects(s).FirstOrDefault(p=>p.Id==Slug(project))??throw new InvalidOperationException("项目已变更。");
        if(expectedHead!=null&&prior.Head!=expectedHead)
            throw new InvalidOperationException("同步期间已经切换提交，请重新打开项目。");
        if(prior.Head==""||!String.Equals(prior.Repo,repo,StringComparison.OrdinalIgnoreCase)||prior.Branch!=branch){
            s.Run("DELETE FROM lab_git_base WHERE project=@0",project);
            s.Run("DELETE FROM lab_git_reference WHERE project=@0",project);
        }
        else if(prior.Head!=commit)
            s.Run("INSERT OR REPLACE INTO lab_git_base(project,previous) VALUES(@0,@1)",project,prior.Head);
        Expect(s.Run("""
            UPDATE lab_projects SET repo=@1,branch=@2,prefix=@3,head=@4,synced=@5,files=@6 WHERE slug=@0
            """,Slug(project),repo,branch,prefix,commit,Now(),files),"项目已变更。");
        return Projects(s).Single(p=>p.Id==project);
    });

    private static object SaveProject(Session s,JsonElement a)
    {
        var id=Slug(Str(a,"project",48));
        var style=Str(a,"style",16);
        if (style is not ("orbit" or "ridge" or "prism" or "tide"))style="orbit";
        string now=Now();
        var create=Flag(a,"create");
        if(create&&s.Number("SELECT 1 FROM lab_projects WHERE slug=@0",id)>0)
            throw new InvalidOperationException("此项目短名已使用，请换一个。");
        s.Run("""
            INSERT INTO lab_projects(slug,title,focus,style,created,updated) VALUES(@0,@1,@2,@3,@4,@4)
            ON CONFLICT(slug) DO UPDATE SET title=excluded.title,focus=excluded.focus,
               style=excluded.style,updated=excluded.updated
            """,id,Need(a,"title",100),Str(a,"focus",800),style,now);
        if (Flag(a,"activate") || s.Number("SELECT COUNT(*) FROM lab_projects")==1)
            Setting(s,JsonValueOf(new{key="lab.active",value=id}));
        return Projects(s).Single(p=>p.Id==id);
    }

    static int Limit(JsonElement a,int fallback=30,int max=150) => Math.Min(max,Int(a,"limit",fallback));
    static List<object> DraftList(Session s,string project) => s.List<object>("""
        SELECT d.id,d.title,d.updated,d.revision,l.managed FROM writing_drafts d JOIN lab_drafts l ON l.draft=d.id
        WHERE l.project=@0 AND d.archived=0 ORDER BY d.updated DESC,d.id
        """,r=>new{id=r.GetString(0),title=r.GetString(1),updated=r.GetString(2),revision=r.GetInt32(3),managed=r.GetBoolean(4)},project);
    static string[] PaperIds(Session s,string project) => s.List("""
        SELECT paper FROM lab_papers l JOIN papers p ON l.paper=p.id WHERE l.project=@0 AND p.deletedAt=''
        ORDER BY l.position ASC,l.added DESC,l.rowid DESC
        """,r=>r.GetString(0),project).ToArray();

    static bool InProject(Session s,string project,string paper) => s.Number("""
        SELECT 1 FROM lab_papers l JOIN papers p ON p.id=l.paper
        WHERE project=@0 AND paper=@1 AND p.deletedAt=''
        """,project,ValidId(paper))==1;
    static void RequirePaper(Session s,string project,string paper)
    {
        if(!InProject(s,project,paper))throw new InvalidOperationException("这篇文献不在所选项目内。");
    }
    static void LinkPaper(Session s,string project,string paper,int position=0)
    {
        if(Get(s,paper).deletedAt!="")throw new InvalidOperationException("这篇文献已在回收站中。");
        s.Run("INSERT OR IGNORE INTO lab_papers(project,paper,added,position) VALUES(@0,@1,@2,@3)",
            project,paper,Now(),position);
    }
    static object SetProjectPapers(Session s,JsonElement a,string project)
    {
        var rows=Strings(a,"papers",32);
        if(rows.Length is <1 or >1000)throw new ArgumentException("每次可选择 1 至 1000 篇论文。");
        var unlink=Flag(a,"unlink");
        var index=Int(a,"position",0,0);
        foreach(var item in rows) {
            if(unlink)s.Run("DELETE FROM lab_papers WHERE project=@0 AND paper=@1",project,ValidId(item));
            else LinkPaper(s,project,ValidId(item),index==0?0:index++);
        }
        return new{project,papers=PaperIds(s,project)};
    }

    // Detect credentials in decoded strings as well as in their JSON representation.
    static void CheckData(JsonElement a)
    {
        switch(a.ValueKind){
            case JsonValueKind.String:
                if(SensitiveText.Detected(a.GetString()!))throw new ArgumentException("内容可能包含凭据，已阻止写入。");
                break;
            case JsonValueKind.Object:
                foreach(var p in a.EnumerateObject()){
                    if(SensitiveText.Detected(p.Name))throw new ArgumentException("不支持此字段。");
                    CheckData(p.Value);
                }
                break;
            case JsonValueKind.Array:
                foreach(var it in a.EnumerateArray())CheckData(it);
                break;
        }
    }
    static string Ticket(JsonElement a)
    {
        var t=Str(a,"ticket",112);
        if(t!=""&&!Regex.IsMatch(t,@"\A[a-zA-Z0-9_.:-]+\z"))throw new ArgumentException("请使用字母或数字生成同步编号。");
        return t;
    }
    static string Digest(JsonElement a) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonText(a))));
    static JsonElement? Replay(Session s,JsonElement a,string project)
    {
        var ticket=Ticket(a);
        if(ticket=="")return null;
        var cached=s.List("SELECT project,digest,response FROM lab_receipts WHERE ticket=@0",
            r=>(project:r.GetString(0),digest:r.GetString(1),response:r.GetString(2)),ticket).SingleOrDefault();
        if(cached.response==null)return null;
        if(cached.project!=project||cached.digest!=Digest(a))
            throw new InvalidOperationException("同步编号已被另一份内容使用，请先检查原记录。");
        return JsonSerializer.Deserialize<JsonElement>(cached.response);
    }
    static object Receipt(Session s,JsonElement a,string project,object result,bool external=true)
    {
        var ticket=Ticket(a);
        var stamp=Now();
        if(external)AddArrival(s,project,JsonValueOf(result),stamp);
        if(ticket!="")s.Run("INSERT INTO lab_receipts(ticket,project,digest,response,saved) VALUES(@0,@1,@2,@3,@4)",
            ticket,project,Digest(a),JsonText(result),stamp);
        return result;
    }
}
