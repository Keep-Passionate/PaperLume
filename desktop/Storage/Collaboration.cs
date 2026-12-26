using System.Text.Json;
using System.Text.Json.Nodes;

namespace PaperLume;

public sealed partial class LibraryStore
{
    static (int Revision,JsonObject Doc,bool Managed) Manuscript(Session s,string project,string id)
    {
        var doc=s.List("""
            SELECT d.revision,d.content,l.managed FROM lab_drafts l JOIN writing_drafts d ON d.id=l.draft
            WHERE d.id=@0 AND l.project=@1 AND d.archived=0
            """,r=>(revision:r.GetInt32(0),body:r.GetString(1),managed:r.GetBoolean(2)),id,project).SingleOrDefault();
        if(doc.body==null)throw new InvalidOperationException("稿件未关联此项目，或已归档。");
        return(doc.revision,JsonNode.Parse(doc.body)?.AsObject()??throw new InvalidDataException("稿件格式异常。"),doc.managed);
    }
    static JsonArray Sections(JsonObject d) => d["sections"] as JsonArray
        ?? throw new InvalidDataException("未找到稿件章节。");
    static JsonObject FindSection(JsonObject d,string key)
    {
        var entry=Sections(d).OfType<JsonObject>().FirstOrDefault(item=>item["id"]?.ToString()==key);
        return entry??throw new InvalidOperationException("章节已移动或删除，请重新取得章节列表。");
    }
    static object ReadManuscript(Session s,JsonElement a,string project)
    {
        var id=Id(a,"draft");
        var (revision,d,managed)=Manuscript(s,project,id);
        var section=Str(a,"section",72);
        var offset=Int(a,"offset",0,0);
        var take=Math.Min(50000,Int(a,"length",16000));
        var text=section==""?"":FindSection(d,section)["text"]?.ToString()??"";
        if(offset>text.Length)throw new ArgumentException("章节的起始位置不正确。");
        // Never include Git extracts, writing assistant history, credentials or other drafts.
        var sections=Sections(d).OfType<JsonObject>().Select(x=>new{
            id=x["id"]?.ToString(),name=x["name"]?.ToString(),kind=x["kind"]?.ToString(),
            size=x["text"]?.ToString().Length??0,goal=x["goal"]?.ToString()
        }).ToArray();
        object? brief=Flag(a,"brief")?new{
            question=d["question"]?.ToString(),approach=d["approach"]?.ToString(),
            evidence=d["evidence"]?.ToString(),limits=d["limits"]?.ToString(),venue=d["venue"]?.ToString()
        }:null;
        return new{project,draft=id,revision,managed,title=d["title"]?.ToString(),sections,section,offset,
            text=text.Substring(offset,Math.Min(take,text.Length-offset)),total=text.Length,brief,
            link="paperlume://draft/"+id+(section==""?"":"?section="+Uri.EscapeDataString(section))};
    }

    static object AssignManuscript(Session s,JsonElement a,string project)
    {
        var draft=Id(a,"draft");
        var owner=s.Text("SELECT project FROM lab_drafts WHERE draft=@0",draft);
        if(Flag(a,"unlink")){
            s.Run("DELETE FROM lab_drafts WHERE draft=@0 AND project=@1",draft,project);
            return true;
        }
        if(owner!=null&&owner!=project)throw new InvalidOperationException("稿件已属于另一个项目，请先在原项目解除关联。");
        if(s.Number("SELECT 1 FROM writing_drafts WHERE id=@0 AND archived=0",draft)!=1)
            throw new InvalidOperationException("请先恢复归档稿件。");
        s.Run("INSERT OR IGNORE INTO lab_drafts(project,draft) VALUES(@0,@1)",project,draft);
        return DraftList(s,project);
    }
    static void CommitDraft(Session s,JsonObject d,string id,int version,string label)
    {
        d["id"]=id;
        Writing(s,"saveDraft",JsonValueOf(new{id,revision=version,checkpoint=label,content=d.ToJsonString(DeskJson)}));
    }
    static object WriteManuscript(Session s,JsonElement a,string project,bool external)
    {
        string id=Str(a,"draft",32),key=Str(a,"section",72),mode=Str(a,"mode",16);
        bool creating=id.Length==0;
        if(mode=="")mode=creating?"create":"append";
        if(creating&&mode!="create"||!creating&&mode is not ("append" or "replace" or "addSection"))
            throw new ArgumentException("请检查稿件、章节和写入方式。");
        string body=Str(a,"text",500000,false);
        int revision=0;
        JsonObject d;
        if(creating){
            id=NewId();
            d=new JsonObject{
                ["id"]=id,["title"]=Need(a,"title",220),["effort"]="max",["sections"]=new JsonArray(),
                ["question"]=Str(a,"question",8000),["venue"]=Str(a,"venue",120),
                ["approach"]=Str(a,"approach",8000),["evidence"]=Str(a,"evidence",8000),["limits"]=Str(a,"limits",8000)
            };
        }else{
            var prior=Manuscript(s,project,ValidId(id));
            if(external&&!prior.Managed)
                throw new InvalidOperationException("这是手工稿。可向该稿件发送带原文的修改建议，或另建协作稿。");
            d=prior.Doc;
            revision=prior.Revision;
            if(Int(a,"revision",0,0)!=revision)
                throw new InvalidOperationException("本机稿件已有新版本，请重新读取，未覆盖原文。");
        }
        if(creating||mode=="addSection"){
            var name=Str(a,"heading",120);
            var kind=Str(a,"sectionKind",24);
            if(kind is not ("abstract" or "intro" or "related" or "method" or "experiment" or "results" or "limits" or "conclusion"))kind="other";
            if(Sections(d).Count>=140)throw new ArgumentException("章节过多。");
            key=NewId();
            Sections(d).Add(new JsonObject{
                ["id"]=key,["name"]=name.Length>0?name:"正文",["kind"]=kind,
                ["goal"]=Str(a,"goal",1600),["text"]=body
            });
            if(creating)d["active"]=key;
        }else{
            if(string.IsNullOrWhiteSpace(body))throw new ArgumentException("同步内容不能为空。");
            var section=FindSection(d,key);
            string original=section["text"]?.ToString()??"";
            if(mode=="replace"){
                var prior=Str(a,"original",500000,false);
                if(prior!=original)throw new InvalidOperationException("原文已变更，请先对照最新版或提交修改建议。");
                section["text"]=body;
            }else section["text"]=original+(original.Trim().Length>0?"\n\n":"")+body;
        }
        CommitDraft(s,d,id,revision,external?"Codex 同步前":"工作台编辑前");
        if(creating)s.Run("INSERT INTO lab_drafts(project,draft,managed) VALUES(@0,@1,@2)",project,id,external);
        return new{project,draft=id,section=key,revision=revision+1,mode,link="paperlume://draft/"+id+"?section="+key};
    }

    // Proposals do not mutate a draft until the local user accepts one. Anchor
    // on a unique literal passage, not on positions in a possibly stale buffer.
    static object AdoptProposal(Session s,JsonElement a,string project)
    {
        var item=Record(s,project,Id(a));
        if(item.Kind!="proposal"||item.State!="open")throw new InvalidOperationException("此建议已经处理。");
        var (revision,d,_)=Manuscript(s,project,item.Draft);
        if(Int(a,"revision",0,0)!=revision)
            throw new InvalidOperationException("稿件版本有变化，请重新核对这处修改。");
        var section=FindSection(d,item.Section);
        string text=section["text"]?.ToString()??"";
        var i=text.IndexOf(item.Quote,StringComparison.Ordinal);
        if(i<0||item.Quote.Length==0||i!=text.LastIndexOf(item.Quote,StringComparison.Ordinal))
            throw new InvalidOperationException("没有唯一匹配的原文，已保留手稿。可复制建议，手工修改。");
        var replacement=item.Body;
        var choice=Int(a,"choice",0,0);
        if(item.Variants!=null){
            if(choice<1||choice>item.Variants.Length)throw new ArgumentException("请先选择一种写法。");
            replacement=item.Variants[choice-1].Text;
            Expect(s.Run("UPDATE lab_rewrites SET chosen=@1 WHERE record=@0 AND chosen=0",item.Id,choice),"这份建议已处理。");
        }else if(choice!=0)throw new ArgumentException("此建议只有一种写法。");
        section["text"]=text[..i]+replacement+text[(i+item.Quote.Length)..];
        CommitDraft(s,d,item.Draft,revision,"采纳 Codex 建议前");
        s.Run("UPDATE lab_records SET state='done',updated=@1 WHERE id=@0",item.Id,Now());
        return new{draft=item.Draft,section=item.Section,revision=revision+1,choice};
    }
}
