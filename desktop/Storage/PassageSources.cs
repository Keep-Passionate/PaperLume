using System.Text.Json;
using System.Text.Json.Nodes;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // A match is a provenance check only. The role and interpretation belong
    // to the author of the note, never to the PDF index.
    sealed record SourcePassage(int Revision,string Role,string Excerpt,string Indexed,int[] OtherPages);

    static void SaveSource(Session s,JsonElement a,string project,string id,string kind,
        string draft,string section,string quote,string paper,int page)
    {
        if(!a.TryGetProperty("grounding",out var source))return;
        if(source.ValueKind!=JsonValueKind.Object||kind!="evidence"||draft==""||section==""||
            quote.Trim().Length is <4 or >6000||paper==""||page<1)
            throw new ArgumentException("请为证据指定稿件、章节、唯一原句、项目论文和物理页码。");
        string role=Need(source,"role",20);
        if(role is not ("support" or "contrast" or "limit" or "method" or "background"))
            throw new ArgumentException("请说明这条材料与稿件原句的关系。");
        var (revision,doc,_)=Manuscript(s,project,draft);
        if(Int(source,"revision",0)!=revision)
            throw new InvalidOperationException("当前稿件版本已改变，请重新选择原句。");
        var text=FindSection(doc,section)["text"]?.ToString()??"";
        int offset=text.IndexOf(quote,StringComparison.Ordinal);
        if(offset<0||offset!=text.LastIndexOf(quote,StringComparison.Ordinal))
            throw new InvalidOperationException("原句不存在或出现多次。请重新选择能唯一定位的文字。");
        string excerpt=Need(source,"excerpt",520);
        var pageText=s.Text("SELECT text FROM body WHERE paperId=@0 AND page=@1",paper,page)??"";
        var indexed=QuotedLine(pageText,excerpt)
            ??throw new InvalidOperationException("未在指定页找到这段原文。请直接选用该页索引中连续的 12 至 520 个字符。");
        if(s.Number("""
            SELECT 1 FROM lab_records r JOIN lab_sources e ON e.record=r.id
            WHERE r.project=@0 AND r.draft=@1 AND r.section=@2 AND r.quote=@3 AND r.paper=@4
              AND r.page=@5 AND e.role=@6 AND e.source_text=@7 AND r.state<>'archived'
              AND r.local_only=(SELECT local_only FROM lab_records WHERE id=@8) LIMIT 1
            """,project,draft,section,quote,paper,page,role,indexed,id)==1)
            throw new InvalidOperationException("本句已关联这段原文。可在稿件依据中核对。");
        // Repeated running heads and table captions can occur on different
        // pages. Report a few alternatives without automatically changing pages.
        var additional=s.List("""
            SELECT page FROM body WHERE paperId=@0 AND page<>@1 AND instr(lower(text),lower(@2))>0
            ORDER BY page LIMIT 4
            """,r=>r.GetInt32(0),paper,page,indexed);
        s.Run("INSERT INTO lab_sources(record,revision,role,excerpt,source_text,other_pages) VALUES(@0,@1,@2,@3,@4,@5)",
            id,revision,role,excerpt,indexed,JsonText(additional));
    }

    static SourcePassage? SourceOf(Session s,DeskItem item)=>s.List("""
        SELECT e.revision,e.role,e.excerpt,e.source_text,e.other_pages FROM lab_sources e
        JOIN lab_papers l ON l.project=@1 AND l.paper=@2 JOIN papers p ON p.id=l.paper
        WHERE e.record=@0 AND p.deletedAt='' AND p.pages>=@3
        """,r=>new SourcePassage(r.GetInt32(0),r.GetString(1),r.GetString(2),r.GetString(3),JsonSerializer.Deserialize<int[]>(r.GetString(4))??[]),
        item.Id,item.Project,item.Paper,item.Page).SingleOrDefault();

    static object PassageSources(Session s,JsonElement a,string project,bool external)
    {
        var draft=Id(a,"draft");
        var (revision,doc,_)=Manuscript(s,project,draft);
        string scope=Str(a,"section",72);
        var sections=Sections(doc).OfType<JsonObject>().GroupBy(t=>t["id"]?.ToString()??"")
            .ToDictionary(t=>t.Key,t=>t.First());
        if(scope!=""&&!sections.ContainsKey(scope))throw new ArgumentException("请核对当前稿件章节。");
        int limit=Limit(a,24,60),start=Int(a,"offset",0,0);
        var rows=s.List("""
            SELECT r.id,r.title,r.body,r.quote,r.paper,r.page,r.section,r.local_only,
                e.revision,e.role,e.excerpt,e.source_text,r.author,l.paper,p.pages,b.text,e.other_pages
            FROM lab_records r JOIN lab_sources e ON r.id=e.record
            LEFT JOIN lab_papers l ON l.project=r.project AND l.paper=r.paper
            LEFT JOIN papers p ON p.id=l.paper AND p.deletedAt=''
            LEFT JOIN body b ON b.paperId=p.id AND b.page=r.page
            WHERE r.project=@0 AND r.draft=@1 AND r.state<>'archived' AND (@2='' OR r.section=@2)
              AND (@3=0 OR r.local_only=0)
            ORDER BY r.pinned DESC,r.updated DESC,r.rowid DESC LIMIT @4 OFFSET @5
            """,r=>{
                string id=r.GetString(0),quote=r.GetString(3),paper=r.GetString(4),section=r.GetString(6);
                var block=sections.GetValueOrDefault(section);
                string body=block?["text"]?.ToString()??"";
                int at=body.IndexOf(quote,StringComparison.Ordinal);
                var status=block==null?"removed":at<0?"changed":
                    at!=body.LastIndexOf(quote,StringComparison.Ordinal)?"ambiguous":"matched";
                int page=r.GetInt32(5);
                bool available=!r.IsDBNull(13)&&!r.IsDBNull(14)&&page<=r.GetInt32(14);
                var matched=available&&!r.IsDBNull(15)&&
                    r.GetString(15).Contains(r.GetString(11),StringComparison.OrdinalIgnoreCase);
                return new{
                    id,title=r.GetString(1),body=Clip(r.GetString(2),700),quote,section,heading=block?["name"]?.ToString()??"",
                    localOnly=r.GetBoolean(7),author=r.GetString(12),status,at=status=="matched"?at:-1,
                    line=status=="matched"?1+body.AsSpan(0,at).Count('\n'):0,available,matched,
                    paper=available?paper:"",page=available?page:0,role=r.GetString(9),savedRevision=r.GetInt32(8),
                    excerpt=available?r.GetString(10):"",indexed=available?r.GetString(11):"",
                    otherPages=available?JsonSerializer.Deserialize<int[]>(r.GetString(16)):[],
                    link="paperlume://record/"+id,projectLink=available?PaperLocation(project,paper,page):""
                };
            },project,draft,scope,external,limit+1,start);
        return new{project,draft,revision,items=rows.Take(limit),more=rows.Count>limit};
    }
}
