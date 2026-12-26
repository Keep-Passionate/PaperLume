using System.Text.Json;
using System.Text.Json.Nodes;

namespace PaperLume;

public sealed partial class LibraryStore
{
    static object ComparePages(Session s,JsonElement a,string project)
    {
        var left=Id(a,"left");
        var right=Id(a,"right");
        if(left==right)throw new ArgumentException("请选择同一项目的两篇不同论文。");
        var guides=CatalogObject(s,"graph.catalog");
        var criteria=CatalogObject(s,"graph.criteria");
        bool include=Flag(a,"text");
        (int page,object value) Side(string id,string field){
            RequirePaper(s,project,id);
            var paper=Get(s,id);
            if(paper.pages<1||paper.deletedAt!="")throw new ArgumentException("对读需要两篇已收录全文的论文。");
            var saved=(int)s.Number("SELECT page FROM lab_bookmarks WHERE project=@0 AND paper=@1",project,id);
            int page=Int(a,field,Math.Clamp(saved,1,paper.pages));
            if(page>paper.pages)throw new ArgumentException("选定页码不在论文中。");
            var guide=guides[id] as JsonObject;
            string? body=include?s.Text("SELECT text FROM body WHERE paperId=@0 AND page=@1",id,page)??"":null;
            return (page,new{paper=id,paper.title,paper.pages,page,code=guide?["code"]?.ToString()??"",
                comparison=criteria[id],total=body?.Length,text=body==null?null:Clip(body,6000),
                projectLink=PaperLocation(project,id,page)});
        }
        var first=Side(left,"leftPage");
        var second=Side(right,"rightPage");
        var link=$"paperlume://project/{project}/compare/{left}/{first.page}/{right}/{second.page}";
        return new{project,left=first.value,right=second.value,link};
    }
}
