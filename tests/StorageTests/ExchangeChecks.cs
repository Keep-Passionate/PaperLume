using PaperLume;
using System.Net;
using System.Text;
using System.Text.Json;

internal static class ExchangeChecks
{
    static int checks;
    static void Ok(bool value,string name)
    {
        if(!value)throw new Exception("Check failed: "+name);
        checks++;
    }
    static JsonElement Json(object obj)=>JsonSerializer.SerializeToElement(obj,JsonSerializerOptions.Web);
    static ExchangePaper Sample(string id,string doi,string ax,string title="Comparison of reading tasks")=>
        new(id,title,"First Author; Second Author","2025","ACL",doi,ax,"Example",["ARCHIVE2"]);

    internal static async Task<int> Run(string root)
    {
        var local=Sample("local","https://doi.org/10.1000/ABC","2401.12345v3");
        var stored=Sample("SAMPLE22","10.1000/abc","2401.12345");
        ExchangePaper.MatchResult Find(ExchangePaper item)=>new ExchangePaper.Index([item]).Find(local);
        Ok(Find(stored).Status=="doi","canonical DOI");
        Ok(Find(stored with{Doi=""}).Status=="arxiv","canonical arXiv");
        Ok(Find(stored with{Doi="",Arxiv=""}).Status=="title","exact title");
        Ok(Find(stored with{Doi="",Arxiv="",Year="2023"}).Status=="conflict","year conflict");
        Ok(Find(stored with{Doi="10.1000/different"}).Status=="conflict","identifier conflict");
        Ok(Find(stored with{Trashed=true}).Status=="conflict","trashed record");
        Ok(new ExchangePaper.Index([stored,stored with{Id="OTHER222"}]).Find(local).Status=="conflict","multiple candidates");
        Ok(Find(stored with{Title="Completely different title",Arxiv="",Doi=""}).Status=="new","new entry");
        Ok(Find(stored with{Doi="10.48550/arXiv.2401.12345",Arxiv=""}).Status=="arxiv","preprint equivalence");
        var dash=local with {Title="Reading long-form studies",Doi="",Arxiv=""};
        Ok(new ExchangePaper.Index([dash]).Find(dash with {Title="Reading long–form studies"}).Status=="title","typographic dash");
        Ok(new ExchangePaper.Index([dash]).Find(dash with {Title="Reading long–form studies",Year="2000"}).Status=="conflict","typography does not override a year mismatch");
        foreach(var (venue,type) in new[]{("ACL","conferencePaper"),("arXiv","preprint"),("JMLR","journalArticle"),("","document")}){
            var payload=Json(ZoteroBridge.Metadata(local with {Venue=venue,Arxiv=venue!=""?local.Arxiv:""},""));
            Ok(payload.GetProperty("itemType").GetString()==type,"item type for "+venue);
            Ok(payload.TryGetProperty("proceedingsTitle",out _)==(type=="conferencePaper"),"proceedings only for a conference");
        }
        Ok(!ZoteroTransport.ValidKey("../A2345")&&ZoteroTransport.ValidKey("ABCD2345"),"safe item key");
        const string stubKey="unique-upload-stub";
        Ok(ZoteroTransport.UploadPath("http://localhost:23119/api/local/uploads/"+stubKey,stubKey)=="local/uploads/"+stubKey,"Zotero upload URL");
        foreach(var url in new[]{"https://example.org/api/local/uploads/","http://localhost:23118/api/local/uploads/","http://127.0.0.1:23119/unexpected/"}){
            try{ZoteroTransport.UploadPath(url+stubKey,stubKey);Ok(false,"non-loopback transfer");}
            catch(InvalidOperationException){checks++;}
        }
        using var store=new LibraryStore(root);
        var entry=store.ImportExchange(local,["First"]);
        var same=store.ImportExchange(stored with{Authors="Name formatted differently"},["Second"]);
        Ok(entry.id==same.id&&same.duplicate&&store.ExchangePapers().Single().Groups.Length==2,"classification preserves the original");
        var state=new SimulatedServer();
        using var http=new HttpClient(state);
        string secret="";
        var client=new ZoteroTransport(_=>secret,(_,value)=>secret=value,http);
        var bridge=new ZoteroBridge(store,client);
        async Task<JsonElement> Call(string op,object args)=>Json(await bridge.Run(op,Json(args),(_,_)=>{},default));
        var preview=await Call("zoteroReview",new {ids=new[]{entry.id}});
        Ok(state.Grants==0&&state.Writes==0,"preview is read only");
        Ok(preview.GetProperty("rows")[0].GetProperty("status").GetString()=="doi","converted DOI");
        var ticket=preview.GetProperty("ticket").GetString();
        try{await Call("zoteroApply",new {ticket,ids=new[]{"not-reviewed"},file=false});Ok(false,"unexpected items");}catch(InvalidOperationException){checks++;}
        var inspection=await Call("zoteroInspect",new{ticket,ids=new[]{entry.id}});
        Ok(inspection.GetProperty("inspected")[0].GetProperty("state").GetString()=="none","read-only file preview");
        Ok(state.Grants==0&&state.Writes==0,"file preview requests no grant");
        var result=await Call("zoteroApply",new {ticket,ids=new[]{entry.id},file=false,group="GRUP2222"});
        Ok(state.Membership&&state.Grants==1&&state.Writes==1,"merge only and authorize");
        Ok(!result.ToString().Contains(state.Token),"no key in result");
        Ok(secret=="","one-use authorization must not persist");
        var inbound=await Call("zoteroReview",new{ids=Array.Empty<string>()});
        await Call("zoteroApply",new {ticket=inbound.GetProperty("ticket").GetString(),ids=new[]{"SAMPLE22"},file=false,newGroup="Third"});
        Ok(store.ExchangePapers().Single().Groups.Length==3&&state.Writes==1,"inbound classification, no remote write");
        var second=store.ImportExchange(Sample("local2","10.1000/second","","A different research question"),[]);
        var lookup=await Call("zoteroReview",new{ids=new[]{second.id}});
        state.Remember=true;
        var created=await Call("zoteroApply",new{ticket=lookup.GetProperty("ticket").GetString(),ids=new[]{second.id},file=false,group="GRUP2222"});
        Ok(state.Created&&created.GetProperty("results")[0].GetProperty("key").GetString()=="NEWITEM2","create bibliographic item");
        Ok(secret.Length==32&&state.Grants==2,"persist explicit durable grant only");
        var pdf=PdfSample.Write(root,"document");
        await client.Upload("ATTACH22",pdf,"Article.pdf",default);
        Ok(state.Uploaded&&state.Confirmed&&state.Grants==2,"three-phase attachment upload");
        state.Refuse=true;
        try{await client.Create("items",new{title="test"},default);Ok(false,"401 fails");}catch(InvalidOperationException){checks++;}
        Ok(secret=="","unrecognized grant cleared");
        CheckProceedings();
        return checks;
    }

    static void CheckProceedings()
    {
        Ok(Conference.FromDoi("10.18653/v1/2025.acl-long.11","ACL")=="2025.acl-long.11","main anthology");
        Ok(Conference.FromDoi("10.18653/v1/2025.findings-acl.1","ACL")==null,"no findings");
        Ok(Conference.FromDoi("10.18653/v1/2026.emnlp-industry.1","EMNLP")==null,"no industry");
        Ok(Conference.FromDoi("10.18653/v1/2026.emnlp-main.1","ACL")==null,"venue mismatch");
        Ok(Conference.Terms("研究多跳检索").Contains("retrieval"),"local bilingual query");
        const string text="We propose a simple comparison for this small research task.";
        var xml=Encoding.UTF8.GetBytes("<collection id='2025.acl'>"+
            string.Concat(new[]{"long","demo","industry","srw"}.Select(v=>"<volume id='"+v+"'><meta><venue>acl</venue></meta><paper id='1'><pdf/><title>Article <fixed-case>Title</fixed-case></title><abstract>"+text+"</abstract></paper></volume>"))+"</collection>");
        var article=Conference.Parse("2025.acl",xml).Single();
        Ok(article.Title=="Article Title"&&article.Key=="2025.acl-long.1","only main proceedings and preserve inline text");
        var examples=Conference.Pick(article,[(1,"Experimental Setup "+text),(2,"References Example Title. We propose a different paper that should not be selected."),(3,text)],"method",[],"",default);
        Ok(examples.Count==1&&examples[0].Excerpt==text&&examples[0].Page==1,"heading, page, references cutoff");
        try{Conference.Parse("2025.acl",Encoding.UTF8.GetBytes("<!DOCTYPE collection [<!ELEMENT collection ANY>]><collection/>"));Ok(false,"DTD blocked");}
        catch(System.Xml.XmlException){checks++;}
        var numbered=Conference.Pick(article,[(1,text+" 1. Introduction"),(2,"References [1] John Example. We propose a new method on a different task."),(3,text.Replace("simple","second"))],"method",[],"",default);
        Ok(numbered.Count==1&&numbered[0].Excerpt==text,"numbered references and running section numbers");
        const string ic="Volume 306: International Conference on Machine Learning";
        const string paper="""
            <div class="paper"><p class="title">A Test &amp; Demonstration</p>
            <span class="authors">First,&nbsp;Second</span>
            <a href="https://proceedings.mlr.press/v306/demo26a.html">abs</a>
            <a href="https://raw.githubusercontent.com/mlresearch/v306/main/assets/demo26a/demo26a.pdf">PDF</a></div>
            """;
        var pmlr=Conference.ParseMl("2026.icml",Encoding.UTF8.GetBytes(ic+
          paper.Replace("demo26a","position26a").Replace("A Test","Position: A Test")+
          paper.Replace("demo26a","../invalid")+paper.Replace("raw.githubusercontent.com","example.org")+paper+paper)).Single();
        Ok(pmlr.Title=="A Test & Demonstration"&&pmlr.Key=="2026.icml:demo26a"&&pmlr.Authors=="First, Second","PMLR venue, slug, allowed PDF, deduplication and markup");
        Ok(pmlr.Pdf!.EndsWith("demo26a/demo26a.pdf")&&pmlr.Url!.EndsWith("demo26a.html"),"PMLR landing page and PDF are distinct");
        const string ni="Advances in Neural Information Processing Systems 38 Main Conference <p class=\"book-meta\">NeurIPS 2025</p>";
        const string main="""
            <li class="conference" data-track="conference"><div class="paper-content">
            <a title="paper title" href="/paper_files/paper/2025/hash/0123456789abcdef0123456789abcdef-Abstract-Conference.html">Test Paper</a>
            <span class="paper-authors">First Author, Second Author</span></div><span>Main Conference Track</span></li>
            """;
        var neurips=Conference.ParseMl("2025.neurips",Encoding.UTF8.GetBytes(ni+main.Replace("Conference.html","Creative_AI_Track.html")+
            main.Replace("2025/hash","2024/hash")+main.Replace("Main Conference","Other")+main)).Single();
        Ok(neurips.Title=="Test Paper"&&neurips.Venue=="NeurIPS 2025"&&neurips.Abstract=="","main papers only, titles are not examples");
        var line=Conference.Pick(neurips,[(4,text)],"method",[],"",default).Single();
        Ok(line.Page==4&&line.Url!.EndsWith("-Abstract-Conference.html")&&line.Pdf!.EndsWith("-Paper-Conference.pdf"),"citation links survive extraction");
        foreach(var probe in new[]{("2025.neurips",ni+main.Replace("Main Conference","Datasets")),("2025.icml",ic+paper),("2026.icml",ic+paper.Replace("v306/","v305/"))}){
            try{Conference.ParseMl(probe.Item1,Encoding.UTF8.GetBytes(probe.Item2));Ok(false,"wrong track or mismatched year");}
            catch(InvalidDataException){checks++;}
        }
    }

    sealed class SimulatedServer:HttpMessageHandler
    {
        internal int Grants,Writes;
        internal bool Membership,Created,Remember,Uploaded,Confirmed,Refuse;
        internal readonly string Token=new('Z',32);
        static HttpResponseMessage Reply(object? value=null,int code=200){
            var res=new HttpResponseMessage((HttpStatusCode)code);
            res.Headers.Add("Zotero-Server-ID","TestServer");
            res.Headers.Add("Zotero-API-Version","3");
            if(value!=null)res.Content=new StringContent(JsonSerializer.Serialize(value),Encoding.UTF8,"application/json");
            return res;
        }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
        {
            var uri=request.RequestUri!;
            Ok(uri.Host=="127.0.0.1"&&uri.Port==23119&&uri.Scheme=="http","only local server");
            var path=uri.AbsolutePath;
            bool has=request.Headers.TryGetValues("Zotero-API-Key",out var keys);
            Ok(request.Headers.Authorization==null,"no unrelated credentials");
            if(request.Method==HttpMethod.Get){
                Ok(!has,"reads use no key");
                if(path=="/api/")return Reply();
                if(path.EndsWith("/children"))return Reply(Array.Empty<object>());
                if(path.EndsWith("/collections"))return Reply(new[]{new{key="GRUP2222",data=new{name="Topic"}}});
                if(path.EndsWith("/items/top"))return Reply(new[]{new{key="SAMPLE22",version=8,data=new{title="Comparison of reading tasks",DOI="10.1000/abc",collections=new[]{"ARCHIVE2"},date="2025",itemType="conferencePaper"}}});
            }
            if(path=="/api/local/authorize"){
                Ok(!has,"authorization must not send a key");Grants++;
                return Reply(new {key=Token,remember=Remember});
            }
            if(path.Contains("/api/local/uploads/")){
                Ok(!has,"local file upload must not carry authorization");
                Uploaded=(await request.Content!.ReadAsByteArrayAsync(ct)).Length>10;
                return Reply(null,201);
            }
            Ok(has&&keys!.Single()==Token,"write authorization");
            Writes++;
            if(Refuse)return Reply(null,401);
            var raw=await request.Content!.ReadAsStringAsync(ct);
            if(request.Method==HttpMethod.Patch){
                var doc=JsonDocument.Parse(raw).RootElement;
                Membership=doc.EnumerateObject().Count()==1 && doc.GetProperty("collections").GetArrayLength()==2&&request.Headers.GetValues("If-Unmodified-Since-Version").Single()=="8";
                return Reply(null,204);
            }
            if(path.EndsWith("/items")){
                var item=JsonDocument.Parse(raw).RootElement[0];
                Created=item.GetProperty("collections")[0].GetString()=="GRUP2222"&&!raw.Contains("local2");
                return Reply(new{successful=new Dictionary<string,object>{{"0",new{key="NEWITEM2"}}}});
            }
            if(path.EndsWith("/file")){
                if(raw.StartsWith("upload=")){Confirmed=true;return Reply(null,204);}
                Ok(raw.Contains("md5=")&&raw.Contains("filesize="),"file upload metadata");
                return Reply(new{prefix="",suffix="",uploadKey="testupload",url="http://localhost:23119/api/local/uploads/testupload"});
            }
            throw new Exception("Unexpected Zotero request.");
        }
    }
}
