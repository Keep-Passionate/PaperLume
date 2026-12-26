using System.Text.Json;
using System.Text.Json.Nodes;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // A result contains an address and enough text to tell similar passages apart.
    // Never search serialized draft objects as strings. They also hold private
    // repository extracts, editor state, assistant history and unrelated materials.
    sealed record ResearchHit(string Type,string Id,string Title,string Excerpt,string Link,
        string Paper="",int Page=0,string Section="",int Revision=0,int Offset=-1,
        string Kind="",bool LocalOnly=false);

    static string WindowOf(string text,string term)
    {
        int at=text.IndexOf(term,StringComparison.OrdinalIgnoreCase);
        if(at<0)return Clip(text,166);
        int start=Math.Max(0,at-66),stop=Math.Min(text.Length,at+term.Length+85);
        if(start>0&&char.IsLowSurrogate(text[start]))--start;
        if(stop<text.Length&&char.IsLowSurrogate(text[stop]))++stop;
        return (start==0?"":"…")+text[start..stop]+(stop==text.Length?"":"…");
    }

    static object FindResearch(Session s,JsonElement a,string project,bool external)
    {
        var query=Need(a,"query",256).Trim();
        if(query.Length==0||query.Contains('\0'))throw new ArgumentException("请输入关键词。");
        int limit=Limit(a,5,16);
        string area=Str(a,"area",16);
        if(area is not ("" or "all" or "reading" or "writing" or "records" or "resources" or "pages"))
            throw new ArgumentException("不支持此检索范围。");
        bool wants(string name)=>area is "" or "all"||area==name;
        var rows=new List<ResearchHit>();
        string sample(string text)=>WindowOf(text,query);
        if(wants("writing")){
            var content=s.List("""
                SELECT d.id,d.title,d.revision,j.value->>'id',j.value->>'name',j.value->>'text'
                FROM lab_drafts l JOIN writing_drafts d ON d.id=l.draft,
                    json_each(CASE WHEN json_valid(d.content) THEN d.content ELSE '{}' END,'$.sections') j
                WHERE l.project=@0 AND d.archived=0 AND j.type='object'
                  AND (instr(lower(j.value->>'text'),lower(@1))>0 OR instr(lower(j.value->>'name'),lower(@1))>0)
                ORDER BY d.updated DESC,j.key LIMIT @2
                """,r=>{
                   var id=r.GetString(0);
                   var section=r.IsDBNull(3)?"":r.GetString(3);
                   var name=r.IsDBNull(4)?"":r.GetString(4);
                   var text=r.IsDBNull(5)?"":r.GetString(5);
                   return new ResearchHit("draft",id,Clip(r.GetString(1),98)+" · "+Clip(name,92),sample(text),
                       "paperlume://draft/"+id+"?section="+Uri.EscapeDataString(section),Section:section,
                       Revision:r.GetInt32(2),Offset:text.IndexOf(query,StringComparison.OrdinalIgnoreCase));
                },project,query,limit);
            rows.AddRange(content);
        }
        if(wants("records")){
            rows.AddRange(s.List("""
                SELECT id,title,body,quote,kind,local_only FROM lab_records
                WHERE project=@0 AND state<>'archived' AND (local_only=0 OR @2=0)
                   AND (instr(lower(title),lower(@1))>0 OR instr(lower(body),lower(@1))>0 OR instr(lower(quote),lower(@1))>0)
                ORDER BY pinned DESC,updated DESC,rowid DESC LIMIT @3
                """,r=>{
                    var body=r.GetString(2);
                    var quote=r.GetString(3);
                    return new ResearchHit("record",r.GetString(0),r.GetString(1),
                        sample(!body.Contains(query,StringComparison.OrdinalIgnoreCase)&&quote.Contains(query,StringComparison.OrdinalIgnoreCase)?quote:body),
                        "paperlume://record/"+r.GetString(0),Kind:r.GetString(4),LocalOnly:r.GetBoolean(5));
                },project,query,external,limit));
        }
        if(wants("resources")){
            rows.AddRange(s.List("""
                SELECT a.id,a.title,a.summary,a.paper,a.kind,a.url FROM paper_resources a
                JOIN lab_papers l ON l.paper=a.paper JOIN papers p ON p.id=a.paper
                WHERE l.project=@0 AND p.deletedAt='' AND a.archived=0
                  AND (instr(lower(a.title||' '||a.summary||' '||a.url),lower(@1))>0)
                ORDER BY a.added DESC LIMIT @2
                """,r=>new ResearchHit("resource",r.GetString(0),r.GetString(1),
                 sample(r.GetString(5).Contains(query,StringComparison.OrdinalIgnoreCase)?r.GetString(5):r.GetString(2)),
                 "paperlume://resource/"+r.GetString(0),r.GetString(3),Kind:r.GetString(4)),project,query,limit));
        }
        if(wants("reading")){
            var catalog=CatalogObject(s,"graph.catalog");
            var criteria=CatalogObject(s,"graph.criteria");
            var inProject=PaperIds(s,project);
            var briefs=ReadingPrompts(s,project);
            var jumps=new List<ResearchHit>();
            bool matches(string? value)=>value?.Contains(query,StringComparison.OrdinalIgnoreCase)==true;
            foreach(var id in inProject){
                if(jumps.Count>=limit)break;
                if(briefs.TryGetValue(id,out var b)){
                    var detail=new[]{b.Question,b.Why,b.Caution}.FirstOrDefault(matches);
                    if(detail!=null){
                        jumps.Add(new("guide",id,b.Question,sample(detail),b.Link,id,b.Page,Kind:"brief"));
                        continue;
                    }
                }
                if(catalog[id] is not JsonObject note)continue;
                string title=note["code"]?.ToString()??"导读";
                if(note["jumps"] is JsonArray passages)foreach(var stop in passages.OfType<JsonObject>()){
                    var comment=stop["comment"]?.ToString()??"";
                    if(!matches(comment)||!int.TryParse(stop["page"]?.ToString(),out int page)||page<1)continue;
                    jumps.Add(new("guide",id,title,sample(comment),PaperLocation(project,id,page),id,page));
                    break;
                }
                if(jumps.Count>=limit)break;
                var fields=new List<string?>{note["headline"]?.ToString(),note["summary"]?.ToString(),note["subtitle"]?.ToString()};
                if(note["focus"] is JsonArray focus)fields.AddRange(focus.Select(t=>t?.ToString()));
                if(criteria[id] is JsonObject axes)fields.AddRange(axes.Select(t=>t.Key+" · "+t.Value?.ToString()));
                var field=fields.FirstOrDefault(matches);
                if(field!=null)jumps.Add(new("guide",id,title,sample(field),"paperlume://paper/"+id,id));
            }
            rows.AddRange(jumps);
            rows.AddRange(s.List("""
                SELECT n.id,p.title,n.comment,n.text,p.id,n.page FROM notes n
                JOIN lab_papers l ON l.paper=n.paperId JOIN papers p ON p.id=l.paper
                WHERE l.project=@0 AND p.deletedAt='' AND
                   (instr(lower(n.comment),lower(@1))>0 OR instr(lower(n.text),lower(@1))>0)
                ORDER BY n.createdAt DESC LIMIT @2
                """,r=>new ResearchHit("note",r.GetString(0),Clip(r.GetString(1),150),
                  sample(matches(r.GetString(2))?r.GetString(2):r.GetString(3)),
                  PaperLocation(project,r.GetString(4),r.GetInt32(5)),r.GetString(4),r.GetInt32(5)),project,query,limit));
            rows.AddRange(s.List("""
                SELECT a.id,t.heading,t.question,t.paper,t.page,t.position,a.title
                FROM lab_routes a JOIN lab_stops t ON t.route=a.id
                JOIN lab_papers l ON l.project=a.project AND t.paper=l.paper JOIN papers p ON p.id=t.paper
                WHERE a.project=@0 AND a.archived=0 AND p.deletedAt='' AND p.pages>=t.page
                  AND instr(lower(a.title||' '||t.heading||' '||t.question),lower(@1))>0
                ORDER BY a.updated DESC,t.position LIMIT @2
                """,r=>new ResearchHit("stop",r.GetString(0),Clip(r.GetString(6),85)+" · "+r.GetString(1),sample(r.GetString(2)),
                  "paperlume://trail/"+r.GetString(0)+"?step="+r.GetInt32(5),r.GetString(3),r.GetInt32(4),Offset:r.GetInt32(5)),project,query,limit));
        }
        var term=NormalizePage(query);
        if(wants("pages")&&term.EnumerateRunes().Take(2).Count()==2)
            rows.AddRange(ProjectPageMatches(s,project,term,limit));
        return new{project,query,items=rows};
    }

    // Three or more code points can use the installed SQLite trigram index.
    // Two-character terms still work for Chinese. Literal verification keeps
    // wildcard punctuation and long repetitive phrases predictable.
    static List<ResearchHit> ProjectPageMatches(Session s,string project,string term,int limit,string paper="")
    {
        bool indexed=term.EnumerateRunes().Take(3).Count()==3;
        string literal="%"+term.Replace("\\","\\\\").Replace("%","\\%").Replace("_","\\_")+"%";
        static string Quote(string value)=>"\""+value.Replace("\"","\"\"")+"\"";
        bool phrase=term.Length>=10&&term.All(char.IsAscii);
        string fts=phrase?Quote(term[..3])+" AND "+Quote(term[^3..]):Quote(term);
        const string shortQuery="""
            SELECT b.paperId,b.page,b.text,p.title FROM body b
            JOIN lab_papers l ON b.paperId=l.paper JOIN papers p ON p.id=b.paperId
            WHERE l.project=@0 AND p.deletedAt='' AND (@1='' OR p.id=@1)
              AND b.text LIKE @2 ESCAPE '\'
            ORDER BY l.position,b.paperId,b.page LIMIT @3
            """;
        const string longQuery="""
            SELECT b.paperId,b.page,b.text,p.title FROM body_fts
            JOIN body b ON b.rowid=body_fts.rowid JOIN lab_papers l ON b.paperId=l.paper
            JOIN papers p ON p.id=b.paperId
            WHERE l.project=@0 AND p.deletedAt='' AND (@1='' OR p.id=@1)
              AND body_fts MATCH @4 AND (@5=0 OR b.text LIKE @2 ESCAPE '\')
            ORDER BY body_fts.rank LIMIT @3
            """;
        object[] args=indexed?[project,paper,literal,limit,fts,phrase]:[project,paper,literal,limit];
        return s.List(indexed?longQuery:shortQuery,r=>{
            var id=r.GetString(0);
            int page=r.GetInt32(1);
            return new ResearchHit("page",id,Clip(r.GetString(3),166),WindowOf(r.GetString(2),term),
                                   PaperLocation(project,id,page),id,page);
        },args);
    }
}
