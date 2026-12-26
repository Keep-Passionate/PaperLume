using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // The same PDF can answer different questions in different projects.
    // Keep the shared catalog and its independent reading order intact.
    private sealed record ProjectPrompt(string Paper,int Revision,string Question,string Why,string Caution,
        int Page,string Excerpt,bool Stale,string Link);
    const string CurrentPrompts="""
        FROM lab_reading q
        JOIN lab_papers l ON l.project=q.project AND l.paper=q.paper
        JOIN papers p ON p.id=q.paper
        WHERE q.project=@0 AND p.deletedAt='' AND NOT EXISTS (
            SELECT 1 FROM lab_reading newer WHERE newer.project=q.project AND newer.paper=q.paper
            AND newer.revision>q.revision)
        """;
    static Dictionary<string,ProjectPrompt> ReadingPrompts(Session s,string project,string[]? ids=null)=>
        s.List("""
            SELECT q.paper,q.revision,q.question,q.why,q.caution,q.page,q.excerpt,
                q.page>0 AND (p.pages<q.page OR q.fingerprint IS NOT p.fingerprint)

            """+CurrentPrompts+(ids==null?"":" AND q.paper IN (SELECT value FROM json_each(@1))"),r=>{
                var stale=r.GetBoolean(7);
                var page=stale?0:r.GetInt32(5);
                var id=r.GetString(0);
                return new ProjectPrompt(id,r.GetInt32(1),r.GetString(2),r.GetString(3),r.GetString(4),
                    page,stale?"":r.GetString(6),stale,page>0?PaperLocation(project,id,page):"paperlume://paper/"+id);
            },ids==null?[project]:new object[]{project,JsonText(ids)}).ToDictionary(x=>x.Paper);

    static object ReadingHeadlines(Session s,string project)=>s.List(
        "SELECT q.paper,q.question,q.revision "+CurrentPrompts,
        r=>new{paper=r.GetString(0),question=r.GetString(1),revision=r.GetInt32(2)},project)
        .ToDictionary(x=>x.paper,x=>new{x.question,x.revision});

    static object ReadingPreview(Session s,JsonElement a)
    {
        var project=CheckProject(s,a);
        var paper=Id(a,"paper");
        RequirePaper(s,project,paper);
        return new{brief=ReadingPrompts(s,project,[paper]).GetValueOrDefault(paper)};
    }

    static object SaveReadingPrompt(Session s,string project,string paper,JsonElement a)
    {
        RequirePaper(s,project,paper);
        if(a.ValueKind!=JsonValueKind.Object||!a.TryGetProperty("revision",out var v)
           ||v.ValueKind!=JsonValueKind.Number||!v.TryGetInt32(out int revision)||revision<0)
            throw new ArgumentException("请先查阅本项目的导读版本。首次写入时版本为 0。");
        var latest=s.Number("SELECT COALESCE(MAX(revision),0) FROM lab_reading WHERE project=@0 AND paper=@1",project,paper);
        if(latest!=revision)throw new InvalidOperationException("项目导读已更新。请重新查看并核对当前版本。");
        var question=Need(a,"question",64);
        var why=Need(a,"why",360);
        var caution=Need(a,"caution",240);
        if(question.Contains('\n')||question.Contains('\r'))throw new ArgumentException("阅读问题限一行。");
        int page=0;
        if(a.TryGetProperty("page",out var n)&&(n.ValueKind!=JsonValueKind.Number||!n.TryGetInt32(out page)||page<1))
            throw new ArgumentException("起读页必须是正整数。");
        var excerpt=Str(a,"excerpt",240);
        if(page==0&&excerpt!="")throw new ArgumentException("摘录需要注明对应的 PDF 页码。");
        if(page>0){
            var text=s.Text("""
                SELECT b.text FROM body b JOIN papers p ON p.id=b.paperId
                WHERE p.id=@0 AND p.pages>=@1 AND p.fingerprint IS NOT NULL AND b.page=@1
                """,paper,page);
            if(string.IsNullOrWhiteSpace(text))throw new ArgumentException("无法读到该页的索引。核对本地 PDF 后再指定起读页。");
            if(excerpt!="")excerpt=QuotedLine(text,excerpt)??
                throw new InvalidOperationException("指定页找不到原文。请保留连续的 12 至 240 个字符。");
        }
        s.Run("""
            INSERT INTO lab_reading(project,paper,revision,question,why,caution,page,excerpt,fingerprint,updated)
            SELECT @0,id,@2,@3,@4,@5,@6,@7,fingerprint,@8 FROM papers WHERE id=@1
            """,project,paper,revision+1,question,why,caution,page,excerpt,Now());
        return new{project,paper,briefRevision=revision+1,link=page>0?PaperLocation(project,paper,page):"paperlume://paper/"+paper};
    }
}
