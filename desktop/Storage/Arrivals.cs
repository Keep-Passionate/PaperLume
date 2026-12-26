using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // The desktop inbox keeps identifiers only. Resolve labels against live project
    // membership so a detached manuscript, private note or trashed paper disappears.
    private const string ArrivalSchema="""
        CREATE TABLE IF NOT EXISTS lab_arrivals (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          project TEXT NOT NULL REFERENCES lab_projects(slug),
          kind TEXT NOT NULL, target TEXT NOT NULL, related TEXT NOT NULL,
          revision INTEGER NOT NULL, created TEXT NOT NULL, seen INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS lab_arrival_project ON lab_arrivals(project,seq DESC);
        CREATE INDEX IF NOT EXISTS lab_arrival_new ON lab_arrivals(project,seq DESC) WHERE seen=0;
        """;

    private const string ArrivalSource="""
         FROM lab_arrivals a
         LEFT JOIN lab_records r ON a.kind='record' AND r.id=a.target AND r.project=a.project
              AND r.author='codex' AND r.local_only=0 AND r.state<>'archived'
         LEFT JOIN lab_routes t ON a.kind='route' AND t.id=a.target AND t.project=a.project
              AND t.author='codex' AND t.archived=0
         LEFT JOIN lab_drafts l ON a.kind='draft' AND l.project=a.project AND l.draft=a.target
         LEFT JOIN writing_drafts d ON d.id=l.draft AND d.archived=0
         LEFT JOIN lab_papers lp ON a.kind IN ('paper','compare','cite','resource') AND lp.project=a.project AND lp.paper=a.target
         LEFT JOIN paper_resources f ON a.kind='resource' AND f.paper=lp.paper AND f.id=a.related AND f.archived=0
         LEFT JOIN papers p ON p.id=lp.paper AND p.deletedAt=''
         LEFT JOIN lab_papers lp2 ON a.kind IN ('compare','cite') AND lp2.project=a.project AND lp2.paper=a.related
         LEFT JOIN papers p2 ON p2.id=lp2.paper AND p2.deletedAt=''
         WHERE a.project=@0 AND (r.id IS NOT NULL OR t.id IS NOT NULL OR d.id IS NOT NULL
                OR (p.id IS NOT NULL AND (a.kind='paper' OR f.id IS NOT NULL OR p2.id IS NOT NULL)))
        """;

    static bool Unseen(Session s,string project)=>s.Number("SELECT 1 "+ArrivalSource+" AND a.seen=0 LIMIT 1",project)==1;

    static object Arrivals(Session s,JsonElement a,string project)
    {
        var before=Int(a,"before",0,0);
        var limit=Limit(a,60,250);
        var scope=Str(a,"scope",16) switch {
            "unseen"=>" AND a.seen=0",
            "paper"=>" AND a.kind IN ('paper','compare','cite','route','resource')",
            "draft"=>" AND (a.kind='draft' OR r.kind='proposal')",
            "record"=>" AND a.kind='record' AND r.kind<>'proposal'",
            _=>""
        };
        var rows=s.List("""
            SELECT a.seq,a.kind,a.target,a.related,a.revision,a.created,a.seen,COALESCE(r.title,t.title,d.title,f.title,p.title),
                   COALESCE(r.kind,'')
            """+" "+ArrivalSource+scope+"""
             AND a.seq<@1 ORDER BY a.seq DESC LIMIT @2
            """,r=>new{seq=r.GetInt32(0),kind=r.GetString(1),target=r.GetString(2),related=r.GetString(3),
                 revision=r.GetInt32(4),created=r.GetString(5),seen=r.GetBoolean(6),title=r.GetString(7),item=r.GetString(8)},
            project,before==0?long.MaxValue:before,limit+1);
        bool more=rows.Count>limit;
        if(more)rows.RemoveAt(limit);
        return new{rows,more};
    }

    static object SeeArrival(Session s,JsonElement a,string project)
    {
        int seq=Int(a,"seq",0);
        if(seq<=0||s.Number("SELECT 1 FROM lab_arrivals WHERE project=@0 AND seq=@1",project,seq)!=1)
            throw new ArgumentException("请先打开这个项目的回传列表。");
        // A concurrent delivery with a higher sequence stays unread.
        if(Flag(a,"through"))
            s.Run("UPDATE lab_arrivals SET seen=1 WHERE project=@0 AND seq<=@1 AND seen=0",project,seq);
        else s.Run("UPDATE lab_arrivals SET seen=1 WHERE project=@0 AND seq=@1",project,seq);
        return new{project,unseen=Unseen(s,project)};
    }

    static void AddArrival(Session s,string project,JsonElement result,string stamp,bool seen=false)
    {
        string Value(string key)=>result.TryGetProperty(key,out var v)&&v.ValueKind==JsonValueKind.String?v.GetString()!:"";
        string target=Value("id"),related="",kind;
        int revision=0;
        if(Value("resource")!=""){
            if(Flag(result,"duplicate")&&!Flag(result,"attached"))return;
            target=Value("paper");kind="resource";related=Value("resource");
        }else if(Value("paper")!=""){
            target=Value("paper");kind="paper";
            if(result.TryGetProperty("briefRevision",out _)){related="brief";revision=Int(result,"briefRevision",0);}
        }else if(Value("draft")!=""){
            target=Value("draft");kind="draft";related=Value("section");
            revision=Int(result,"revision",0);
        }else if(Value("from")!=""){
            if(Flag(result,"duplicate")||Value("kind") is not ("cite" or "compare"))return;
            target=Value("from");kind=Value("kind");related=Value("to");
        }else if(target!=""){
            kind=result.TryGetProperty("total",out _)?"route":"record";
            if(seen){
                var check=kind=="route"?"SELECT 1 FROM lab_routes WHERE project=@0 AND id=@1 AND author='codex'":
                    "SELECT 1 FROM lab_records WHERE project=@0 AND id=@1 AND author='codex' AND local_only=0";
                if(s.Number(check,project,target)!=1)return;
            }
        }else return;
        s.Run("""
            INSERT INTO lab_arrivals(project,kind,target,related,revision,created,seen) VALUES(@0,@1,@2,@3,@4,@5,@6)
            """,project,kind,target,related,revision,stamp,seen);
    }

    static void RestoreArrivals(Session s)
    {
        // Existing receipts predate this inbox. Restore them as seen, in commit order.
        foreach(var row in s.List("SELECT project,response,saved FROM lab_receipts ORDER BY rowid",
            r=>(project:r.GetString(0),result:r.GetString(1),stamp:r.GetString(2)))){
            try{
                using var doc=JsonDocument.Parse(row.result);
                if(doc.RootElement.ValueKind==JsonValueKind.Object)
                    AddArrival(s,row.project,doc.RootElement,row.stamp,true);
            }catch(JsonException){ /* A malformed legacy receipt cannot be opened. */ }
        }
    }
}
