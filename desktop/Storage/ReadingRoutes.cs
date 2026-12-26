using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // A plan is a set of page pointers and prompts. Only a reader action can
    // record completion. An unavailable paper cannot leak through a stale plan.
    const string RouteSql="""
        SELECT a.id,a.project,a.title,a.goal,a.author,a.created,a.updated,a.archived,
          COUNT(*),SUM(t.completed<>''),SUM(l.paper IS NOT NULL AND p.deletedAt='' AND p.pages>=t.page)
        FROM lab_routes a JOIN lab_stops t ON a.id=t.route
        LEFT JOIN lab_papers l ON a.project=l.project AND t.paper=l.paper
        LEFT JOIN papers p ON l.paper=p.id
        WHERE a.project=@0 AND (a.archived=@1 OR @1<0) AND (a.id=@2 OR @2='')
        GROUP BY a.id ORDER BY a.updated DESC,a.rowid DESC LIMIT @3
        """;
    internal sealed record RouteHead(string Id,string Project,string Title,string Goal,string Author,
        string Created,string Updated,bool Archived,int Total,int Done,int Available,string Link);
    static List<RouteHead> Routes(Session s,string project,bool archived,int limit=500,string? id=null)
    {
        return s.List(RouteSql,r=>new RouteHead(r.GetString(0),r.GetString(1),r.GetString(2),
          r.GetString(3),r.GetString(4),r.GetString(5),r.GetString(6),r.GetBoolean(7),r.GetInt32(8),r.GetInt32(9),
          r.GetInt32(10),"paperlume://trail/"+r.GetString(0)),project,id!=null?-1:archived?1:0,id??"",limit);
    }

    static object Trail(Session s,string project,string id,bool external)
    {
        var route=Routes(s,project,false,1,id).SingleOrDefault();
        if(route==null||external&&route.Archived)throw new ArgumentException("路线不存在或已归档。");
        var steps=s.List("""
            SELECT t.position,t.paper,t.page,t.heading,t.question,t.completed,
              (l.paper IS NOT NULL AND p.deletedAt='' AND p.pages>=t.page)
            FROM lab_stops t
            LEFT JOIN lab_papers l ON l.project=@0 AND t.paper=l.paper
            LEFT JOIN papers p ON p.id=l.paper
            WHERE t.route=@1 ORDER BY t.position
            """,r=>{
             bool available=r.GetBoolean(6);
             var paper=available?r.GetString(1):"";
             return new{position=r.GetInt32(0),paper,page=available?r.GetInt32(2):0,available,
                heading=available?r.GetString(3):"原文暂不可用",question=available?r.GetString(4):"",
                completed=r.GetString(5),link=available?$"paperlume://paper/{paper}?page={r.GetInt32(2)}":""};
           },project,id);
        return new{route,steps};
    }

    object CreateRoute(Session s,JsonElement a,string project,bool external)
    {
        var title=Need(a,"title",108);
        var goal=Str(a,"goal",900);
        var entries=Required(a,"steps");
        if(entries.ValueKind!=JsonValueKind.Array||entries.GetArrayLength() is 0 or >30)
            throw new ArgumentException("一条精读路线需要 1 至 30 个阅读位置。");
        if(s.Number("SELECT 1 FROM lab_routes WHERE project=@0 AND archived=0 AND title=@1",project,title)>0)
            throw new ArgumentException("项目里已有同名路线。请先核对已有内容或改名。");
        var route=NewId();
        var stamp=Now();
        s.Run("""
            INSERT INTO lab_routes(id,project,title,goal,author,created,updated)
            VALUES(@0,@1,@2,@3,@4,@5,@5)
            """,route,project,title,goal,external?"codex":"user",stamp);
        int i=0;
        HashSet<(string,int,string)> used=[];
        foreach(var entry in entries.EnumerateArray()){
            var paper=Id(entry,"paper");
            RequirePaper(s,project,paper);
            var page=Int(entry,"page",0);
            var heading=Need(entry,"heading",130);
            var question=Need(entry,"question",1200);
            if(!used.Add((paper,page,heading)))throw new ArgumentException("同一页的阅读任务重复，请检查标题。");
            if(page<=0||page>s.Number("SELECT pages FROM papers WHERE id=@0",paper)||!File.Exists(ManagedPath(paper)))
                throw new ArgumentException($"第 {i+1} 站没有可定位的本地 PDF 页。");
            s.Run("""
                INSERT INTO lab_stops(route,position,paper,page,heading,question)
                VALUES(@0,@1,@2,@3,@4,@5)
                """,route,++i,paper,page,heading,question);
        }
        return Routes(s,project,false,1,route).Single();
    }
    static object RouteProgress(Session s,JsonElement a,string project)
    {
        var id=Id(a);
        if(a.TryGetProperty("archived",out var flag)&&flag.ValueKind is JsonValueKind.True or JsonValueKind.False){
            if(!flag.GetBoolean()&&s.Number("""
                SELECT 1 FROM lab_routes a JOIN lab_routes b ON a.project=b.project AND a.title=b.title
                WHERE a.id=@0 AND b.id<>a.id AND b.archived=0
                """,id)>0)throw new ArgumentException("先归档项目中当前同名的路线，再恢复此版本。");
            Expect(s.Run("UPDATE lab_routes SET archived=@0,updated=@1 WHERE id=@2 AND project=@3",
                flag.GetBoolean(),Now(),id,project),"路线不存在。");
        }else{
            var completed=Required(a,"done");
            if(completed.ValueKind is not (JsonValueKind.True or JsonValueKind.False))throw new ArgumentException("请确认完成状态。");
            var position=Int(a,"position",0);
            var stamp=Now();
            Expect(s.Run("""
                UPDATE lab_stops SET completed=@0 WHERE route=@1 AND position=@2
                 AND EXISTS (SELECT 1 FROM lab_routes a JOIN lab_papers l ON l.project=a.project
                   JOIN papers p ON p.id=l.paper WHERE a.id=@1 AND a.project=@3 AND a.archived=0
                   AND p.id=lab_stops.paper AND p.deletedAt='' AND p.pages>=lab_stops.page)
                """,completed.GetBoolean()?stamp:"",id,position,project),"阅读位置已失效，请核对路线。");
            s.Run("UPDATE lab_routes SET updated=@0 WHERE id=@1",stamp,id);
        }
        return Trail(s,project,id,false);
    }
}
