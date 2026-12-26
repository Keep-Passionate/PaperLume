using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // Validate a local navigation request in one read transaction. Rebuild the
    // address from scoped identifiers. Never pass the supplied string to a shell,
    // an external handler, the filesystem or the browser.
    internal string OpenAddress(JsonElement a)=>Read(s=>{
        string project=CheckProject(s,a),link=Need(a,"link",512);
        var invalid=new ArgumentException("请使用此项目中可用的研光链接。");
        if(!link.StartsWith("paperlume://",StringComparison.Ordinal))throw invalid;
        var target=LaunchTarget.Parse(link)??throw invalid;
        if(target.Project!=""&&target.Project!=project)throw invalid;
        int pageFor(string id,int requested){
            RequirePaper(s,project,id);
            int pages=(int)s.Number("SELECT pages FROM papers WHERE id=@0",id);
            if(pages<1||requested>pages)throw new ArgumentException("全文不可用或页码超出范围。");
            if(requested>0)return requested;
            var saved=(int)s.Number("SELECT page FROM lab_bookmarks WHERE project=@0 AND paper=@1",project,id);
            return Math.Clamp(saved,1,pages);
        }
        string id=target.Value;
        switch(target.Kind){
            case "project" when id==project:
                return "paperlume://project/"+project;
            case "compare":{
                int left=pageFor(id,target.Page),right=pageFor(target.Other,target.OtherPage);
                return $"paperlume://project/{project}/compare/{id}/{left}/{target.Other}/{right}";
            }
            case "paper":
                return PaperLocation(project,id,pageFor(id,target.Page));
            case "record":
                if(s.Number("SELECT 1 FROM lab_records WHERE project=@0 AND id=@1 AND local_only=0 AND state<>'archived'",project,id)!=1)throw invalid;
                return "paperlume://record/"+id;
            case "resource":
                if(s.Number("""
                    SELECT 1 FROM paper_resources a JOIN lab_papers l ON a.paper=l.paper
                    JOIN papers p ON p.id=a.paper WHERE l.project=@0 AND a.id=@1 AND a.archived=0 AND p.deletedAt=''
                    """,project,id)!=1)throw invalid;
                return $"paperlume://project/{project}/resource/{id}";
            case "draft":{
                var (_,doc,_)=Manuscript(s,project,id);
                var section=target.Section;
                if(section!="")FindSection(doc,section);
                var address="paperlume://draft/"+id+(section==""?"":"?section="+section);
                return target.Tex?address+(section==""?"?":"&")+"tex=1":address;
            }
            case "trail":
                if(s.Number("SELECT 1 FROM lab_routes WHERE id=@0 AND project=@1 AND archived=0",id,project)!=1)throw invalid;
                if(target.Page==0)return "paperlume://trail/"+id;
                if(s.Number("""
                    SELECT 1 FROM lab_stops t JOIN lab_papers l ON l.paper=t.paper JOIN papers p ON p.id=t.paper
                    WHERE t.route=@0 AND l.project=@1 AND t.position=@2 AND p.deletedAt='' AND p.pages>=t.page
                    """,id,project,target.Page)!=1)throw invalid;
                return $"paperlume://trail/{id}?step={target.Page}";
            default:throw invalid;
        }
    });
}
