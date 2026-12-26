using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using PaperLume;

internal static class WorkspaceChecks
{
    public static int Run(string path)
    {
        int n=0;
        static JsonElement J(object a) => JsonSerializer.SerializeToElement(a,new JsonSerializerOptions(JsonSerializerDefaults.Web));
        void Is(bool expected,string why){if(!expected)throw new Exception("Workspace failure: "+why);n++;}
        void Reject(Action fn,string name){
            try{fn();}catch(Exception e) when(e is ArgumentException or InvalidOperationException or InvalidDataException or IOException){n++;return;}
            throw new Exception("Should reject "+name);
        }
        using var db=new LibraryStore(path);
        JsonElement Ui(object a)=>J(db.Handle("workspace",J(a)));
        JsonElement Agent(object a)=>J(db.Workspace(J(a)));
        string K(JsonElement o,string key="id")=>o.GetProperty(key).GetString()!;
        int Count(string project)=>Agent(new{action="overview",project}).GetProperty("papers").GetArrayLength();
        Reject(()=>Agent(new{action="project",project="abc",title="a"}),"remote administrative calls");
        Reject(()=>Ui(new{action="project",project="../",title="a"}),"unsafe slug");
        Ui(new{action="project",project="atlas",title="星图",focus="核对事实。"});
        Ui(new{action="project",project="map",title="地图",style="ridge"});
        Reject(()=>Ui(new{action="project",project="map",create=true,title="甲"}),"overwrite on create");
        Is(Agent(new{action="projects"}).GetProperty("projects").GetArrayLength()==2,"two lines");
        Is(K(Agent(new{action="projects"}),"active")=="atlas","default workspace");
        Ui(new{action="active",project="map"});
        Is(K(Agent(new{action="projects"}),"active")=="map","switch workspace");
        var request=new{action="material",project="atlas",kind="note",title="原始假设",body="待检验",ticket="fixture-01"};
        string note=K(Agent(request));
        Is(K(Agent(request))==note,"replay record");
        Reject(()=>Agent(new{action="material",project="map",kind="note",title="a",body="b",ticket="fixture-01"}),"replay in different project");
        Reject(()=>Agent(new{action="material",project="atlas",kind="note",title="a",body="b",ticket="fixture-01"}),"replay different content");
        Reject(()=>Agent(new{action="record",project="map",id=note}),"foreign note");
        Reject(()=>Agent(new{action="material",project="map",kind="note",title="a",body="b",link="file:///test"}),"file URI");
        Reject(()=>Agent(new{action="material",project="map",kind="note",title="a",body="b",link="https://example.org/doc?token=abc"}),"private URL");
        Reject(()=>Agent(new{action="material",project="map",kind="note",title="a",body="sk-" + new string('z',60)}),"credential");
        var prompt=Ui(new{action="material",project="atlas",kind="question",title="核对",body="两个数据集的口径一致吗？"});
        var taskId=K(prompt);
        Is(Agent(new{action="overview",project="atlas"}).GetProperty("pending").GetArrayLength()==1,"pending");
        Reject(()=>Agent(new{action="material",project="map",kind="answer",parent=taskId,title="回答",body="只有一个数据集。"}),"cross answer");
        Agent(new{action="material",project="atlas",kind="answer",parent=taskId,title="回答",body="检查分母。"});
        Is(K(Agent(new{action="record",project="atlas",id=taskId}),"state")=="done","resolve thread");
        Is(Agent(new{action="records",project="atlas",parent=taskId}).GetArrayLength()==2,"prompt and answer");
        Is(Agent(new{action="records",project="atlas",query="假设"}).GetArrayLength()==1,"record search");
        Reject(()=>Agent(new{action="state",project="atlas",id=note,state="archived"}),"agent archive");
        Ui(new{action="state",project="atlas",id=note,state="archived"});
        Is(Agent(new{action="records",project="atlas",state="archived"}).GetArrayLength()==1,"archive is reversible");
        Ui(new{action="state",project="atlas",id=note,state="saved",pinned=true});
        Is(K(Agent(new{action="records",project="atlas"})[0])==note,"pinned record");
        var create=new{action="write",project="atlas",title="研究稿",text="Original.",heading="引言",sectionKind="intro",ticket="draft1"};
        var saved=Agent(create);
        string d=K(saved,"draft"),sect=K(saved,"section");
        Is(K(Agent(create),"draft")==d,"replay manuscript");
        string Body()=>K(Agent(new{action="draft",project="atlas",draft=d,section=sect}),"text");
        Is(Body()=="Original.","persisted draft");
        Reject(()=>Agent(new{action="draft",project="map",draft=d}),"foreign draft");
        Reject(()=>Agent(new{action="write",project="atlas",draft=d,section=sect,text="stale",revision=0}),"missing revision");
        var patch=new{action="write",project="atlas",draft=d,section=sect,text="Next.",revision=1,ticket="append-1"};
        Agent(patch);Agent(patch);
        Is(Body()=="Original.\n\nNext.","append only once");
        Reject(()=>Agent(new{action="write",project="atlas",draft=d,section=sect,text="mistake",revision=1}),"stale revision");
        Reject(()=>Agent(new{action="write",project="atlas",draft=d,section=sect,text="mistake",mode="replace",original="unrelated",revision=2}),"stale original");
        var prop=Agent(new{action="material",project="atlas",kind="proposal",draft=d,section=sect,quote="Original.",body="Changed.",title="更精确"});
        Is(Body().StartsWith("Original."),"proposal has no side effects");
        Reject(()=>Agent(new{action="adopt",project="atlas",id=K(prop),revision=2}),"remote adoption");
        Reject(()=>Ui(new{action="adopt",project="atlas",id=K(prop),revision=1}),"stale adoption");
        Ui(new{action="adopt",project="atlas",id=K(prop),revision=2});
        Is(Body()=="Changed.\n\nNext.","adopted in UI");
        Is(J(db.Handle("draftVersions",J(new{id=d}))).GetArrayLength()==2,"pre-change snapshots");
        Ui(new{action="state",project="atlas",id=K(prop),state="archived"});
        Is(K(Ui(new{action="state",project="atlas",id=K(prop),state="restore"}),"state")=="done","restore adopted proposal without reopening");
        Reject(()=>Ui(new{action="state",project="atlas",id=K(prop),state="open"}),"proposal cannot be applied twice");
        Is(Agent(new{action="records",project="atlas",draft=d,section=sect}).GetArrayLength()==1,"discussion scoped to draft section");
        Reject(()=>Agent(new{action="records",project="map",draft=d,section=sect}),"foreign draft filter");
        var privateDraft=Ui(new{action="write",project="atlas",title="个人稿",text="a a"});
        string personal=K(privateDraft,"draft"),segment=K(privateDraft,"section");
        Reject(()=>Agent(new{action="write",project="atlas",draft=personal,section=segment,text="no",revision=1}),"personal draft protected");
        var ambiguous=K(Agent(new{action="material",project="atlas",kind="proposal",draft=personal,section=segment,quote="a",body="b",title="同步"}));
        Reject(()=>Ui(new{action="adopt",project="atlas",id=ambiguous,revision=1}),"ambiguous passage");
        Ui(new{action="assign",project="atlas",draft=personal,unlink=true});
        Reject(()=>Agent(new{action="draft",project="atlas",draft=personal}),"unlinked draft");
        Reject(()=>Ui(new{action="material",associate=true,localOnly=true,project="atlas",draft=personal,title="Only here",body="Snippet",kind="note"}),"local-only must not grant draft access");
        Reject(()=>Agent(new{action="draft",project="atlas",draft=personal}),"still unlinked");
        Directory.CreateDirectory(db.Inbox);
        const string title="Reading Across Sources: A Guide to Multi-Hop Evidence";
        File.Copy("web/public/sample.pdf",Path.Combine(db.Inbox,"demo.pdf"));
        var spec=new{action="import",project="atlas",title,code="Guide",file="demo.pdf",url="https://example.org/guide",
            summary="审查直接与间接证据。",collections=new[]{"学习"},jumps=new[]{new{page=2,comment="提取直接证据。"}},
            criteria=new Dictionary<string,string>{{"研究问题","研究什么？"}},ticket="paper01"};
        object BadFile(string file,string name)=>new{action="import",project="atlas",title=name,code="x",file,url="https://example.org",summary="x"};
        Reject(()=>Agent(BadFile("../x.pdf",title)),"traversal");
        Reject(()=>Agent(BadFile("demo.pdf","A different title entirely")),"incorrect PDF");
        Reject(()=>Agent(new{action="import",project="atlas",title,code="Guide",file="demo.pdf",url="https://example.org",summary="x",
            jumps=new[]{new{page=500,comment="outside"}}}),"out-of-bounds guide");
        Is(Count("atlas")==0&&Directory.GetFiles(Path.Combine(path,"papers")).Length==0,"failed import is atomic");
        var paper=Agent(spec);
        var id=K(paper,"paper");
        Is(paper.GetProperty("attached").GetBoolean()&&Count("atlas")==1,"guided paper and PDF");
        Is(paper.GetProperty("guidePages").GetInt32()==1,"guided jump");
        Is(K(Agent(spec),"paper")==id&&Count("atlas")==1,"idempotent import");
        Reject(()=>Agent(new{action="page",project="map",paper=id,page=1}),"foreign page");
        Is(Agent(new{action="search",project="atlas",query="间接证据"}).GetProperty("items").GetArrayLength()==1,"find a guide summary");
        string ask=K(Ui(new{action="material",project="atlas",kind="question",title="请核对",body="证据",paper=id,page=2}));
        Agent(new{action="material",project="atlas",kind="answer",title="原文",body="请查看第二页。",parent=ask});
        Is(Agent(new{action="records",project="atlas",paper=id}).GetArrayLength()==2,"reply inherits paper link");
        Reject(()=>Agent(new{action="records",project="map",paper=id}),"cross-project records hidden");
        Ui(new{action="shelf",project="map",papers=new[]{id}});
        Is(Count("map")==1,"shared paper");
        var text=K(Agent(new{action="page",project="map",paper=id,page=1}),"text");
        Is(text.Length>50,"indexed body");
        Is(Agent(new{action="search",project="atlas",query="evidence",fullText=true}).GetProperty("hits").GetArrayLength()>0,"full-text search");
        Ui(new{action="shelf",project="map",papers=new[]{id},unlink=true});
        Is(Count("map")==0&&Count("atlas")==1,"unlink one side");
        string target=K(Agent(new{action="import",project="atlas",title="A prior paper",code="Other",doi="10.1234/sample",summary="待补全文。"}),"paper");
        Reject(()=>Agent(new{action="relation",project="atlas",from=id,to=target,kind="cite",page=1,quote="absent fictional line",basis="unverified"}),"invented quote");
        Agent(new{action="relation",project="atlas",from=id,to=target,kind="compare",basis="Compare evidence."});
        Is(Agent(new{action="relation",project="atlas",from=target,to=id,kind="compare",basis="Duplicate."}).GetProperty("duplicate").GetBoolean(),"bidirectional comparison");
        var cite=Agent(new{action="relation",project="atlas",from=id,to=target,kind="cite",page=1,quote=text[..32],basis="Literal text check."});
        Is(!cite.GetProperty("duplicate").GetBoolean(),"page evidence");
        Is(Agent(new{action="search",project="atlas",paper=id}).GetProperty("items")[0].GetProperty("relations").GetArrayLength()==2,"relations returned");
        var privateId=K(Ui(new{action="material",project="map",kind="question",localOnly=true,title="private fragment",body="lab-only fragment"}));
        Is(K(Ui(new{action="record",project="map",id=privateId}),"body")=="lab-only fragment","local access");
        Is(!Agent(new{action="overview",project="map"}).GetRawText().Contains("lab-only fragment"),"private overview");
        Is(Agent(new{action="records",project="map",parent=privateId}).GetArrayLength()==0,"private threads");
        Reject(()=>Agent(new{action="record",project="map",id=privateId}),"private record");
        Reject(()=>Agent(new{action="material",project="map",kind="answer",parent=privateId,title="answer",body="private"}),"private response");
        Is(Ui(new{action="locate",type="record",id=privateId}).GetString()=="map","link resolution");
        Reject(()=>Agent(new{action="locate",type="record",id=privateId}),"no external lookup");
        var step=new{heading="Check evidence",question="Where is the claim?",paper=id,page=1};
        var plan=new{action="route",project="atlas",title="Check two concepts",goal="Compare",steps=new[]{step},ticket="synthetic-trail"};
        var trail=Agent(plan);
        var tid=K(trail);
        Is(K(trail,"link")=="paperlume://trail/"+tid,"route link");
        Is(K(Agent(plan))==tid&&Agent(new{action="trails",project="atlas"}).GetArrayLength()==1,"route retry");
        Is(Ui(new{action="locate",type="trail",id=tid}).GetString()=="atlas","locate trail");
        Reject(()=>Agent(new{action="route",project="atlas",title="Not a duplicate",steps=new[]{step,step}}),"identical stop");
        Reject(()=>Agent(new{action="route",project="atlas",title="Bad",steps=new object[]{step,new{paper=id,page=9001,heading="Title",question="Test"}}}),"invalid physical page");
        Reject(()=>Agent(new{action="trails",project="map",id=tid}),"route outside scope");
        Reject(()=>Agent(new{action="route",project="map",title="Invalid",steps=new[]{step}}),"unassigned paper");
        Is(Agent(new{action="trails",project="atlas"}).GetArrayLength()==1,"failed imports rolled back");
        var progress=new{action="progress",project="atlas",id=tid,position=1,done=true};
        Reject(()=>Agent(progress),"agent cannot mark read");
        Reject(()=>Ui(new{action="progress",project="map",id=tid,position=1,done=true}),"wrong progress owner");
        Is(Ui(progress).GetProperty("route").GetProperty("done").GetInt32()==1,"reader completion");
        Ui(new{action="shelf",project="atlas",papers=new[]{id},unlink=true});
        var unavailable=Agent(new{action="trails",project="atlas",id=tid});
        Is(unavailable.GetProperty("route").GetProperty("available").GetInt32()==0&&!unavailable.GetRawText().Contains(id)
          &&!unavailable.GetRawText().Contains(step.question),"hidden step and private content");
        Reject(()=>Ui(progress),"stale completion");
        Ui(new{action="shelf",project="atlas",papers=new[]{id}});
        Is(Ui(new{action="progress",project="atlas",id=tid,position=1,done=false}).GetProperty("route").GetProperty("done").GetInt32()==0,"reader reopens");
        Ui(new{action="progress",project="atlas",id=tid,archived=true});
        Reject(()=>Agent(new{action="trails",project="atlas",id=tid}),"archived route rejected");
        Is(Agent(new{action="trails",project="atlas"}).GetArrayLength()==0,"archived route hidden");
        Ui(new{action="progress",project="atlas",id=tid,archived=false});
        Is(Agent(new{action="overview",project="atlas"}).GetProperty("trails").GetArrayLength()==1,"route present in overview");
        var members=Ui(new{action="shelves"});
        Is(members.EnumerateArray().Any(o=>K(o,"paper")==id&&K(o,"project")=="atlas"),"graph scope lookup");
        Reject(()=>Agent(new{action="shelves"}),"project scope is desktop only");
        foreach(string key in new[]{"graph.criteria","graph.edges"}){
            var v=(string)db.Handle("getSetting",J(new{key}));
            var current=v+" ";
            Is((bool)db.Handle("setting",J(new{key,expected=v,value=current})),"conditional change");
            Is(!(bool)db.Handle("setting",J(new{key,expected=v,value="stale"})),"reject stale graph");
            Is((string)db.Handle("getSetting",J(new{key}))==current,"graph unchanged on conflict");
            Is((bool)db.Handle("setting",J(new{key,expected=current,value=v})),"retry original contribution");
        }
        var optionA=new{label="动作先行",text="First alternative.",chinese="先说明动作。",strength="直接。",limit="需交代范围。",
            sources=new[]{new{paper=id,page=1,why="查看第一页的问题设定。"}}};
        var optionB=new{label="问题先行",text="Second alternative.",chinese="先提出问题。",strength="背景充分。",limit="需要下一句给出动作。",
            sources=new[]{new{link="https://example.org/paper",why="只参考论证顺序。"}}};
        object Multi(object[] variants,string ticket="",string kind="proposal")=>new{action="material",project="atlas",draft=d,section=sect,
            quote="Next.",title="讨论两种说法",body="改写目标。",kind,variants,ticket};
        Reject(()=>Agent(Multi([optionA])),"variant count");
        Reject(()=>Agent(Multi([optionA,optionA])),"duplicate variants");
        Reject(()=>Agent(Multi([optionA,optionB],"","note")),"only proposals");
        Reject(()=>Agent(Multi([optionA,new{label="缺少分析",text="new"}])),"missing Chinese tradeoffs");
        object Invalid(object link)=>new{label="bad source",text="invalid",chinese="示例",strength="优点",limit="限制",sources=new[]{link}};
        Reject(()=>Agent(Multi([optionA,Invalid(new{paper=id,page=8800,why="not indexed"})])),"bad source page");
        Reject(()=>Agent(Multi([optionA,Invalid(new{link="file:///test",why="path"})])),"bad source URL");
        Reject(()=>Agent(Multi([optionA,Invalid(new{paper=target,page=1,why="metadata"})])),"metadata only");
        var multi=Multi([optionA,optionB],"multi-check");
        var proposal=K(Agent(multi));
        Is(Body()=="Changed.\n\nNext."&&K(Agent(multi))==proposal,"proposal replay without mutation");
        var readback=new{action="record",project="atlas",id=proposal};
        Is(Agent(readback).GetProperty("variants").GetArrayLength()==2,"full record returns alternatives");
        var inspect=new{action="review",project="atlas",id=proposal};
        Reject(()=>Agent(inspect),"context limited to user");
        var context=Ui(inspect);
        Is(context.GetProperty("line").GetInt32()==3&&context.GetProperty("match").GetBoolean(),"exact passage and line");
        Reject(()=>Ui(new{action="adopt",project="atlas",id=proposal,revision=3}),"no default choice");
        Reject(()=>Ui(new{action="adopt",project="atlas",id=proposal,revision=3,choice=4}),"out of range choice");
        Reject(()=>Ui(new{action="adopt",project="atlas",id=proposal,revision=2,choice=2}),"review stale");
        var adopt=new{action="adopt",project="atlas",id=proposal,revision=3,choice=2};
        Reject(()=>Agent(adopt),"local adoption only");
        Ui(adopt);
        Is(Body()=="Changed.\n\nSecond alternative.","exact replacement excludes explanations");
        Is(Agent(readback).GetProperty("chosen").GetInt32()==2,"record of chosen alternative");
        Is(J(db.Handle("draftVersions",J(new{id=d}))).GetArrayLength()==3,"one new history snapshot");
        Reject(()=>Ui(adopt),"no repeat");
        return n;
    }
}
