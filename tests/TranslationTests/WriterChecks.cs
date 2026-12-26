using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using PaperLume;
using static TranslationTests.Fixture;

namespace TranslationTests;

internal static class WriterChecks
{
    const string Draft="f3b21d153fa244ddb648c6c08bc4469c";
    static JsonElement Args(string effort="max",bool excerpt=false,bool consent=false,string content=Input,bool fresh=false)
    {
        var input=JsonSerializer.Serialize(new{
            task="sentence",section="Introduction",title="",venue="",question="",approach="",evidence="",limits="",passage=content,request="",
            examples=new[]{new{id="P1",title="Example",venue="ACL",excerpt="A demonstration."}},
            materials=excerpt?new[]{new{id="M1",text="Chosen line"}}:[]});
        return JsonSerializer.SerializeToElement(new{id=Draft,effort,input,include=consent,fresh});
    }
    static string Answer(string example="P1",string evidence="M1",int options=3)=>JsonSerializer.Serialize(new{
        diagnosis="建议",outline=Array.Empty<string>(),missing=new[]{"补充实验"},
        examples=new[]{new{id=example,zh="中译",advantage="优点",caution="注意"}},
        variants=Enumerable.Range(0,options).Select(i=>new{label="表述"+i,en="Text "+i,zh="中文"+i,advantage="优点",drawback="缺点",bestFor="条件",
            evidence=evidence==""?Array.Empty<string>():new[]{evidence}}).ToArray()
    });

    public static async Task ModelAndCache()
    {
        var api=new Stub();
        using var client=new HttpClient(api);
        Dictionary<string,string> cache=[];
        var assistant=new WritingAssistant(()=>Token,(_,h)=>cache.GetValueOrDefault(h),(_,h,s)=>cache[h]=s,client);
        var efforts=new List<string>();
        api.OnSend=async (r,ct)=>{
            var body=await r.Content!.ReadAsStringAsync(ct);
            NoSecret(body);
            Check(!body.Contains(Draft) && !body.Contains("github.com"),"Leaked local metadata");
            Check(r.RequestUri!.ToString()=="https://api.openai.com/v1/responses","Wrong provider");
            using var doc=JsonDocument.Parse(body);
            var req=doc.RootElement;
            Check(req.GetProperty("stream").GetBoolean()&&!req.GetProperty("store").GetBoolean(),"Streaming or storage setting");
            Check(req.GetProperty("model").GetString()=="gpt-6.3-astra","Unexpected model");
            var f=req.GetProperty("text").GetProperty("format");
            Check(f.GetProperty("strict").GetBoolean(),"Structured output must be strict");
            Check(f.GetProperty("schema").GetProperty("properties").GetProperty("variants").GetProperty("minItems").GetInt32()==3,"Wrong alternative count");
            efforts.Add(req.GetProperty("reasoning").GetProperty("effort").GetString()!);
            return Stream(Delta(Answer())+Done,End.Eof,19);
        };
        var input=Args(excerpt:true,consent:true);
        var first=await assistant.Run(input,_=>{},default);
        NoSecret(JsonSerializer.Serialize(first));
        var second=JsonSerializer.SerializeToElement(await assistant.Run(input,_=>{},default));
        Check(second.GetProperty("cached").GetBoolean()&&api.Calls==1,"Matching request should reuse local answer");
        foreach(var level in new[]{"low","medium","high","xhigh","max"})
            await assistant.Run(Args(level,true,true,fresh:level=="max"),_=>{},default);
        Check(efforts.SequenceEqual(["max","low","medium","high","xhigh","max"]),"Effort dropped");
        Check(cache.Count==5,"Effort cache isolation");
    }

    public static async Task PrivacyAndRejections()
    {
        var api=new Stub();
        using var client=new HttpClient(api);
        var assistant=new WritingAssistant(()=>Token,(_,_)=>null,(_,_,_)=>throw new Assertion("Invalid output cached"),client);
        Task Run(JsonElement a)=>assistant.Run(a,_=>{},default);
        await Reject<InvalidOperationException>(()=>Run(Args(excerpt:true)),"摘录");
        await Reject<ArgumentException>(()=>Run(Args("impossible")),"思考");
        await Reject<ArgumentException>(()=>Run(Args(content:Token)),"拦截");
        await Reject<ArgumentException>(()=>Run(Args(content:"sk-"+new string('x',31))),"凭据");
        Check(api.Calls==0,"Validation occurred after transport");
        foreach(var body in new[]{Answer("P2",""),Answer(evidence:"M8"),Answer(evidence:"",options:2),"{bad"}){
            api.OnSend=(_,_)=>Task.FromResult(Stream(Delta(body)+Done));
            await Reject<InvalidOperationException>(()=>Run(Args()));
        }
        api.OnSend=(_,_)=>Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized){Content=new StringContent(Token)});
        await Reject<InvalidOperationException>(()=>Run(Args()),"密钥");
        api.OnSend=(_,_)=>Task.FromResult(Stream(Delta("partial"),End.WaitForCancellation));
        using var cancel=new CancellationTokenSource(150);
        await Reject<OperationCanceledException>(()=>assistant.Run(Args(),_=>{},cancel.Token));
    }

    public static async Task GitBoundary()
    {
        await PaperSource();
        string lines=string.Join('\n',new[]{"refs/heads/main","refs/heads/test/new","refs/heads/bad..branch","refs/tags/demo","refs/heads/--help","refs/heads/ trailing"}
            .Select(s=>new string('f',40)+"\t"+s));
        Check(RepositoryReader.BranchNames(lines).Select(b=>b.Name).SequenceEqual(["main","test/new"]),"Read branch names without tags or invalid refs");
        Check(RepositoryReader.ValidateRepo("https://github.com/octo/demo.git")=="octo/demo","Repo canonicalization");
        foreach(var x in new[]{"--exec","octo/../demo","https://example.org/org/repo","octo/repo?branch=t","git@host:org/repo"})
            await Reject<ArgumentException>(()=>Task.FromResult(RepositoryReader.ValidateRepo(x)));
        foreach(var x in new[]{"--all","refs/../outside","ref:other","x;echo","refs/.internal"})
            await Reject<ArgumentException>(()=>Task.FromResult(RepositoryReader.ValidateBranch(x)));
        foreach(var file in new[]{"secrets.txt",".env","src/.test.json","id_rsa.txt","../README.md","eval/sealed/examples.csv","data/private_key.yml","secret.json","private/token.txt","image.png"})
            Check(!RepositoryReader.Eligible(file),"Unsafe file in preview");
        Check(RepositoryReader.Eligible("docs/notes.md"),"Expected research markdown file");
        var older=new Dictionary<string,string>{{"docs/notes.md","a"},{"remove.md","b"},{"same.txt","a"}};
        var newer=new Dictionary<string,string>{{"docs/notes.md","b"},{"add.md","c"},{"same.txt","a"}};
        var changes=RepositoryReader.Differences(older,newer,false,false);
        Check(changes.Length==3&&changes.Single(x=>x.Path=="add.md").Status=="added"&&
            changes.Single(x=>x.Path=="docs/notes.md").Status=="modified"&&changes.Single(x=>x.Path=="remove.md").Status=="removed","tree comparison");
        Check(RepositoryReader.Differences(older,newer,true,true).Single().Status=="modified","partial trees must not invent additions or deletions");
        Check(!RepositoryReader.Differences(older,newer,true,false).Any(x=>x.Status=="added"),"partial baseline");
        Check(!RepositoryReader.Differences(older,newer,false,true).Any(x=>x.Status=="removed"),"partial latest");
        var raw="top\nsk-"+new string('a',31)+"\n-----BEGIN "+"PRIVATE KEY-----\ncontent\n-----END "+"PRIVATE KEY-----\nnormal";
        var view=RepositoryReader.Sanitize("notes.md","c",raw);
        Check(view.Redacted==4&&view.Text.Split('\n').Length==6&&!view.Text.Contains("content")&&view.Text.EndsWith("normal"),"Redaction line numbering");
    }

    static async Task PaperSource()
    {
        var commit=new string('a',40);
        var blob=new string('b',40);
        var repo="https://github.com/octo/demo/tree/";
        foreach(var x in new[]{repo+"main",repo+commit+"?a=b",repo+commit+"/dir",repo.Replace("github.com","third.example")+commit,
            repo.Replace("demo","demo.git")+commit,repo.Replace("octo","..")+commit})
            await Reject<ArgumentException>(()=>Task.FromResult(PublicCode.Parse(x)));
        var folder=Directory.CreateTempSubdirectory("papercode");
        try{
            var raw=Encoding.UTF8.GetBytes("first\nsk-"+new string('h',44)+"\nlast");
            var entries=new[]{
                new{path="docs/guide.md",sha=blob,mode="100644",size=raw.Length,type="blob"},
                new{path=".env",sha=blob,mode="100644",size=3,type="blob"},
                new{path="giant.txt",sha=blob,mode="100644",size=999999,type="blob"},
                new{path="link.md",sha=blob,mode="120000",size=12,type="blob"},
                new{path="fake.js",sha="../bad",mode="100644",size=12,type="blob"}
            };
            var data=JsonSerializer.SerializeToElement(new{tree=entries,truncated=true});
            var filtered=PublicCode.Filter(data);
            Check(filtered.Truncated&&filtered.Files.Single().Path=="docs/guide.md","Safe public list");
            var api=new Stub();
            using var client=new HttpClient(api);
            int count=0;
            api.OnSend=(r,_)=>{
                count++;
                Check(r.Headers.Authorization==null&&r.Method==HttpMethod.Get,"Anonymous and read-only");
                Check(r.RequestUri!.AbsoluteUri=="https://api.github.com/repos/octo/demo/git/"+
                    (count==1?"trees/"+commit+"?recursive=1":"blobs/"+blob),"Pinned API request");
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){
                    Content=count==1?new StringContent(data.GetRawText()):new ByteArrayContent(raw)
                });
            };
            var service=new PublicCode(folder.FullName,client);
            await service.Open(repo+commit,null,default);
            await Reject<ArgumentException>(()=>service.Open(repo+commit,".env",default));
            await Reject<ArgumentException>(()=>service.Open(repo+commit,"docs/other.md",default));
            for(int i=0;i<2;i++){
                var preview=(RepositoryReader.Preview)await service.Open(repo+commit,"docs/guide.md",default);
                Check(preview.Redacted==1&&preview.Text.EndsWith("last")&&preview.Commit==commit,"Source sanitization and local reuse");
            }
            Check(count==2,"Only one tree and one selected blob can be fetched");
            Check(!folder.GetFiles("*",SearchOption.AllDirectories).Any(f=>File.ReadAllText(f.FullName).Contains(new string('h',44))),
                "Never store raw credential lines");
        }finally{folder.Delete(true);}
    }

    public static Task FileAssociations()
    {
        var pairUri="paperlume://project/atlas/compare/"+Draft+"/3/"+new string('9',32)+"/17";
        Check(LaunchTarget.Parse(pairUri) is {Kind:"compare",Project:"atlas",Page:3,OtherPage:17},"Comparison link");
        Check(LaunchTarget.Parse(pairUri+"/extra")==null&&LaunchTarget.Parse(pairUri.Replace("/3/","/0/"))==null,"Invalid comparison page");
        Check(LaunchTarget.Parse(pairUri.Replace(new string('9',32),Draft))==null,"Same document refused");
        Check(LaunchTarget.Parse("paperlume://project/atlas/paper/"+Draft+"?page=3") is {Kind:"paper",Project:"atlas",Page:3},"Project reading link");
        Check(LaunchTarget.Parse("paperlume://project/../paper/"+Draft+"?page=3")==null,"Unsafe project");
        Check(LaunchTarget.Parse("paperlume://project/atlas/paper/"+Draft+"?page=0")==null,"Invalid scoped page");
        Check(LaunchTarget.Parse("paperlume://trail/"+Draft+"?step=4") is {Kind:"trail",Page:4},"Reading plan link");
        Check(LaunchTarget.Parse("paperlume://trail/"+Draft+"?step=0")==null,"Invalid reading step");
        Check(LaunchTarget.Parse("paperlume://writing")?.Kind=="writing","Protocol routing");
        Check(LaunchTarget.Parse("paperlume://paper/"+Draft+"?page=11")?.Page==11,"Page routing");
        Check(LaunchTarget.Parse("paperlume://draft/"+Draft+"?section=intro_1&tex=1") is {Section:"intro_1",Tex:true},"Draft routing");
        Check(LaunchTarget.Parse("paperlume://draft/"+Draft+"?tex=1") is {Tex:true},"TeX routing");
        foreach(var bad in new[]{"paperlume://draft/"+Draft+"?section=../open","paperlume://draft/"+Draft+"?tex=2","paperlume://paper/"+Draft+"?page=-2","paperlume://file/c:/file.pdf","paperlume://library?uri=else",
            "paperlume://collection/"+Draft+"?page=2","paperlume://writing%22/../","\\\\host\\paper.pdf","relative.pdf","--config"})
            Check(LaunchTarget.Parse(bad)==null,"Unsafe launch argument accepted");
        return Task.CompletedTask;
    }

    public static Task DraftExports()
    {
        var r=JsonSerializer.SerializeToElement(new{title="One & two",sections=new[]{new{name="引言",text="Try 22% & rank_2.\nEnd."}},
            references=new[]{new{title="Example",authors="A.",venue="ACL",url="https://aclanthology.org/N19-1423/"}},history=Token,materials=Token});
        foreach(var fmt in new[]{"md","tex","docx"}){
            var bytes=Manuscript.Format(r,fmt);
            if(fmt=="docx"){
                using var zip=new ZipArchive(new MemoryStream(bytes));
                foreach(var file in zip.Entries){
                    using var stream=file.Open();
                    NoSecret(XDocument.Load(stream).ToString());
                }
                Check(zip.GetEntry("word/styles.xml")!=null&&zip.GetEntry("word/_rels/document.xml.rels")!=null,"No Word styles or source links");
            }else{
                var text=Encoding.UTF8.GetString(bytes);
                NoSecret(text);
                Check(text.Contains("aclanthology.org")&&text.Contains("引言"),"Missing citation or heading");
                if(fmt=="tex")Check(text.Contains(@"22\% \& rank\_2"),"Unsafe TeX");
            }
        }
        var mixed=JsonSerializer.SerializeToElement(new{title="Local draft",byline="Anonymous Author",
            sections=new[]{new{name="Writing",text="See [1, 2] for $x_i$."}},
            references=new[]{new{title="Paper A",authors="A",venue="Journal 2026",url="https://doi.org/10.1234/name_1"},
                new{title="Paper B",authors="",venue="",url=""}}});
        var md=Encoding.UTF8.GetString(Manuscript.Format(mixed,"md"));
        Check(md.Contains("Anonymous Author")&&md.Contains("https://doi.org/10.1234/name_1")&&md.Contains("[2] Paper B.")&&!md.Contains("<>"),"Local citations in Markdown");
        using(var zip=new ZipArchive(new MemoryStream(Manuscript.Format(mixed,"docx")))){
            var doc=XDocument.Load(zip.GetEntry("word/document.xml")!.Open()).ToString();
            var links=XDocument.Load(zip.GetEntry("word/_rels/document.xml.rels")!.Open()).ToString();
            Check(doc.Contains("Anonymous Author")&&doc.Contains("Paper B")&&doc.Contains("$x_i$"),"Word body preserved");
            Check(links.Contains("https://doi.org/10.1234/name_1")&&!links.Contains("Target=\"\""),"Local Word links");
        }
        foreach(var url in new[]{"file:///tmp/example","https://other.invalid/paper","https://doi.org@other.invalid/a"}){
            var bad=JsonSerializer.SerializeToElement(new{title="Local",sections=new[]{new{name="test",text="example"}},
                references=new[]{new{title="Test",authors="",venue="",url}}});
            try{Manuscript.Format(bad,"docx");throw new Exception("Unapproved link accepted");}catch(ArgumentException){}
        }
        return Task.CompletedTask;
    }
}
