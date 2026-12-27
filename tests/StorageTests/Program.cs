using PaperLume;
using System.Collections.Concurrent;
using System.IO.Compression;
using System.Text.Json;

var parent = Path.GetFullPath(Path.Combine("work", "storage", "runs"));
var root = Directory.CreateDirectory(Path.Combine(parent, Guid.NewGuid().ToString("N"))).FullName;
Console.WriteLine($"Generated fixture directory: {Path.GetRelativePath(Environment.CurrentDirectory, root)}");
try
{
    var integration = new Integration(root);
    integration.Run();
    var extra=CollisionChecks.Run(Path.Combine(root,"conflicts"));
    Console.WriteLine($"Collision and purge checks passed: {extra}");
    Console.WriteLine("Exchange and proceedings checks passed: "+await ExchangeChecks.Run(Path.Combine(root,"bridge")));
    Console.WriteLine("Workspace checks passed: "+WorkspaceChecks.Run(Path.Combine(root,"workspace")));
    if (args.Contains("--bench")) Bench.Run(Path.Combine(root, "bench"));
    Console.WriteLine("PASS");
}
finally
{
    if (!args.Contains("--keep") && Path.GetDirectoryName(root) == parent &&
        Guid.TryParseExact(Path.GetFileName(root), "N", out _))
        Directory.Delete(root, recursive: true);
}

internal sealed class Integration(string root)
{
    private int checks;
    private LibraryStore store = null!;

    private void Check(bool ok, string name)
    {
        if (!ok) throw new Exception("FAIL: " + name);
        ++checks;
    }

    private void Reject<T>(Action act, string name) where T: Exception
    {
        try { act(); }
        catch (T) { ++checks; return; }
        throw new Exception("Not rejected: " + name);
    }

    private static JsonElement Json(object input) => JsonSerializer.SerializeToElement(input);
    private static string Text(JsonElement e, string property) => e.GetProperty(property).GetString()!;
    private JsonElement Call(string op, object? args = null) => Json(store.Handle(op, Json(args ?? new { })));
    private JsonElement Papers() => Call("library").GetProperty("papers");
    private JsonElement Paper(string id) => Papers().EnumerateArray().Single(p => Text(p,"id") == id);
    private JsonElement Search(string query) => Call("search", new {query});
    private JsonElement Update(string id, object patch) => Call("update", new {id, patch});
    private LibraryStore.ImportResult Import(string path, string? collection = null, string? attach = null) =>
        (LibraryStore.ImportResult)store.ImportPdf(path, collection, attach);

    void DraftChecks()
    {
        var id = Guid.NewGuid().ToString("N");
        JsonElement Save(int revision,string title,string checkpoint="") =>
            Call("saveDraft",new {id,revision,checkpoint,content=JsonSerializer.Serialize(new {title,sections=Array.Empty<string>()})});
        Check(Call("resumeDraft").GetArrayLength()==0,"empty recent drafts");
        Check(Call("drafts").GetArrayLength()==0,"starts with no manuscript");
        Check(Save(0,"初稿").GetProperty("revision").GetInt32()==1,"first draft");
        Save(1,"改稿","采纳前");
        Reject<InvalidOperationException>(()=>Save(1,"旧稿"),"revision conflict");
        var versions=Call("draftVersions",new {id});
        Check(versions.GetArrayLength()==1 && Text(versions[0],"label")=="采纳前","snapshot");
        var version=Text(versions[0],"id");
        Check(JsonDocument.Parse(Call("draftVersion",new {id,version}).GetString()!).RootElement.GetProperty("title").GetString()=="初稿","read snapshot");
        Reject<InvalidOperationException>(()=>Call("draftVersion",new {id=Guid.NewGuid().ToString("N"),version}),"wrong draft cannot read version");
        Reject<ArgumentException>(()=>Save(2,"sk-"+new string('x',30)),"reject token in draft");
        Check(Call("draft",new {id}).GetProperty("revision").GetInt32()==2,"failed save does not advance");
        for (int i=2;i<35;i++) Save(i,"draft "+i,"edit");
        Check(Call("draftVersions",new {id}).GetArrayLength()==30,"bounded snapshots");
        Call("archiveDraft",new {id,archived=true});
        Check(Call("drafts")[0].GetProperty("archived").GetBoolean(),"archive");
        Check(Call("resumeDraft").GetArrayLength()==0,"skip archived on open");
        Call("archiveDraft",new {id,archived=false});
        Check(!Call("drafts")[0].GetProperty("archived").GetBoolean(),"restore");
        var recentDraft=Call("resumeDraft")[0];
        Check(Text(recentDraft,"id")==id&&recentDraft.GetProperty("revision").GetInt32()==35&&Text(recentDraft,"content")==Text(Call("draft",new{id}),"content"),"resume a consistent snapshot");
        for(int i=0;i<22;i++) store.RememberAnswer(id,"q"+i,"v"+i);
        Check(store.FindAnswer(id,"q21")=="v21" && store.FindAnswer(id,"q0")==null,"bounded writer cache");
        Check(store.FindAnswer(Guid.NewGuid().ToString("N"),"q21")==null,"draft-scoped cache");
    }

    public void Run()
    {
        var dir = Path.Combine(root, "library");
        string path = PdfSample.Write(root, "alpha");
        string second = PdfSample.Write(root, "beta", 4, title: "Different article title", suffix:"-alternate");
        string malformed = Path.Combine(root, "not.pdf");
        File.WriteAllText(malformed, "This is not a PDF.");
        string broken = Path.Combine(root, "broken.pdf");
        File.WriteAllText(broken, "%PDF-1.4\n%%EOF");
        string backup = Path.Combine(root, "backup.zip");
        string id, note;
        using (store = new LibraryStore(dir))
        {
            Check(Papers().GetArrayLength() == 0, "empty library");
            DraftChecks();
            Reject<InvalidDataException>(() => Import(malformed), "invalid header");
            Check(Papers().GetArrayLength() == 0 && !Directory.EnumerateFiles(Path.Combine(dir,"papers")).Any(), "invalid import cleanup");
            var imported = Import(path, "分类甲");
            id = imported.id;
            Check(!imported.duplicate && imported.title == "alpha", "initial import");
            Check(store.PdfPath(id) != null && File.ReadAllBytes(store.PdfPath(id)!).SequenceEqual(File.ReadAllBytes(path)), "byte-identical managed copy");
            Check(store.PdfPath("../") == null && store.PdfPath(Guid.NewGuid().ToString("N")) == null,"path validation");
            Check(Import(path,"分类乙").duplicate && Papers().GetArrayLength()==1, "duplicate fingerprint");
            Check(Paper(id).GetProperty("collections").GetArrayLength()==2, "two memberships");
            var groups = Call("library").GetProperty("collections");
            var group = Text(groups[0], "id");
            Call("collection",new { id=group, name="检索", color="#abcdef" });
            Check(Paper(id).GetProperty("collections").EnumerateArray().Any(e=>e.GetString()=="检索"),"rename preserves membership");
            Reject<ArgumentException>(()=>Call("collection",new {name="检索"}),"duplicate collection");
            Call("removeCollection",new {id=group});
            Check(Paper(id).GetProperty("collections").GetArrayLength()==1,"remove collection preserves paper");
            var edited = Update(id, new {status="reading", page=2, openedAt="2000-01-01T08:00:00.123Z",
                starred=true, tags=new[]{"Q&A","q&a","中文"}, collections=new[]{"分类乙","分类甲"} });
            Check(Text(edited,"status")=="reading" && edited.GetProperty("starred").GetBoolean() &&
                edited.GetProperty("tags").GetArrayLength()==2, "progress and tag update");
            Reject<ArgumentException>(()=>Update(id,new {status="not-a-status",page=8}),"reading status validation");
            Check(Paper(id).GetProperty("page").GetInt32()==2,"rejected update atomic");
            var brokenId = Import(broken).id;
            var completed = new List<string>();
            Reject<OperationCanceledException>(()=>store.IndexPending(new CancellationToken(true), completed.Add),"index cancellation");
            Check(completed.Count==0 && Call("stats").GetProperty("pending").GetInt32()==2,"pending survives cancellation");
            store.IndexPending(default, completed.Add);
            Check(completed.Count==2 && completed[0]==id && completed[1]==brokenId,"index callback order");
            Check(Call("stats").GetProperty("indexed").GetInt32()==1 && Call("stats").GetProperty("failed").GetInt32()==1,
                "one bad PDF isolated");
            Check(Text(Call("indexErrors")[0],"id")==brokenId,"failed file report");
            var paper=Paper(id);
            Check(Text(paper,"title")=="Fast Retrieval of Local Literature" && Text(paper,"authors")=="Test Authors" &&
                Text(paper,"doi")=="10.0000/lit.local" && Text(paper,"arxiv")=="2501.01234" &&
                Text(paper,"abstract").Contains("test fixture") && paper.GetProperty("pages").GetInt32()==3,"first-page metadata");
            var hits=Search("CrOsS-modal corpus");
            Check(hits.GetArrayLength()==1 && Text(hits[0],"id")==id && hits[0].GetProperty("page").GetInt32()==2 &&
                Text(hits[0],"snippet").Contains("discovery"), "FTS phrase case-insensitive match");
            Check(Search("fast").GetArrayLength()==1 && Search("  ").GetArrayLength()==0,"one match per paper");
            Check(Search("77").GetArrayLength()==1 && Search("%")[0].GetProperty("page").GetInt32()==2 &&
                Search("_")[0].GetProperty("page").GetInt32()==2, "short literal LIKE escaping");
            foreach(var term in new[]{"\" OR 1=1;--","NEAR(mythical)", "???", "😀", "a/b\"c","Aa%_",@"\\","::","a*b"})
                Check(Search(term).GetArrayLength()==0, "literal search: "+term);

            var importedEntry = new {title="Conflicting metadata",doi="https://doi.org/10.0000/LIT.LOCAL",
                authors="Another Name",venue="Test",tags=new[]{"Batch"},collections=new[]{"阅读清单"},
                notes=new[]{"My note","My note"}};
            var merged = Call("addEntry",new {entry=importedEntry});
            Check(Text(merged,"id")==id && merged.GetProperty("duplicate").GetBoolean(), "normalized DOI reuse");
            Check(Text(Paper(id),"venue")=="Test" && Text(Paper(id),"authors")=="Test Authors" &&
                Text(Paper(id),"title")==Text(paper,"title"),"merge only missing fields");
            Call("addEntry",new {entry=importedEntry});
            Check(Call("notes").GetArrayLength()==1,"note import idempotent");
            Check(Text(Call("addEntry",new {entry=new {title="arXiv match",arxiv="https://arxiv.org/pdf/2501.01234v5.pdf"}}),"id")==id,
                "arXiv version reuse");
            Check(Text(Call("addEntry",new {entry=new {title="  Fast  retrieval of Local literature. "}}),"id")==id,
                "title normalization");
            var another = Text(Call("addEntry",new {entry=new {title="Fast retrieval of Local Literature",doi="10.0000/other"}}),"id");
            Check(another!=id && store.PdfPath(another)==null,"conflicting identifier preserved");
            Reject<InvalidOperationException>(()=>Import(path,null,another),"no double attachment");
            Check(Import(second,null,another).id==another,"attach PDF to entry");
            Reject<InvalidOperationException>(()=>Import(second,null,id),"no attachment overwrite");
            Update(another,new {title="User supplied title"});
            store.IndexPending(default, completed.Add);
            Check(Text(Paper(another),"title")=="User supplied title", "index does not overwrite title");
            Call("reindex",new {id=another});
            store.IndexPending(default, completed.Add);
            Check(Search("discovery").GetArrayLength()==2,"reindex without duplicate hits");
            Call("trash",new {ids=new []{another}});
            Check(Search("discovery").GetArrayLength()==1 && File.Exists(store.PdfPath(another)), "trash hides search, keeps file");
            Check(Import(second).duplicate && Text(Paper(another),"deletedAt")=="", "same-file restore");
            Call("trash", new {ids=new[]{another,brokenId}});
            Reject<InvalidOperationException>(()=>Call("purge",new { ids=new[]{another,id} }),"batch purge validation");
            Check(store.PdfPath(another)!=null && Text(Paper(another),"deletedAt")!="", "invalid batch rollback");
            Call("restore",new {ids=new[] {another}});
            Check(Search("alternate").GetArrayLength()==1,"restore full text");
            Call("trash",new {ids=new[]{another}});
            var secondManaged=store.PdfPath(another)!;
            using (var locked = File.Open(secondManaged,FileMode.Open,FileAccess.Read,FileShare.Read))
            {
                Call("purge",new {ids=new[]{another,brokenId}});
                // Windows defers deleting the locked PDF. Unix can unlink the open file.
                var waiting = Call("stats").GetProperty("cleanupPending").GetInt32();
                Check(OperatingSystem.IsWindows()
                    ? waiting==1 && File.Exists(secondManaged)
                    : waiting==0 && !File.Exists(secondManaged),"locked attachment lifecycle");
            }
            Check(Papers().GetArrayLength()==1 && File.Exists(second) && File.Exists(broken) && !File.Exists(Path.Combine(dir,"papers",brokenId+".pdf")),
                "purge preserves all sources");
            var highlight=Call("saveNote",new {note=new {id="",paperId=id,page=2,text="Cross-modal",comment="说明",
                color="#fac123",rects=new[]{new {x=.75,y=.8,w=.5,h=.3}}}});
            note=Text(highlight,"id");
            var region=highlight.GetProperty("rects")[0];
            Check(region.GetProperty("w").GetDouble()==.25 && region.GetProperty("h").GetDouble()<=.2,"clip highlight");
            var changed=Call("saveNote",new {note=new {id=note,paperId=id,page=2,text="Cross-modal",comment="修改",
                color="#123abc",rects=highlight.GetProperty("rects")}});
            Check(Text(changed,"createdAt")==Text(highlight,"createdAt") && Text(changed,"comment")=="修改","edit note");
            Reject<InvalidOperationException>(()=>Call("saveNote",new{note=new{id=note,paperId=another,text="Wrong paper"}}),"prevent note move");
            Reject<ArgumentException>(()=>Call("saveNote",new{note=new{paperId=id,text="invalid",color="red"}}),"validate color");
            Check(Call("notes",new {paperId=id}).GetArrayLength()==2,"notes by paper");
            Call("setting",new {key="theme",value="night"});
            Check(Call("getSetting",new {key="missing"}).GetString()=="","missing setting");
            foreach (string key in new[] {"mind."+id,"graph."+id,"draft."+id}) {
                string value = new string('首',2 * 1024 * 1024);
                Call("setting",new {key,value});
                Check(Call("getSetting",new {key}).GetString()==value,"large setting round trip");
                Check(!Call("library").GetProperty("settings").TryGetProperty(key,out _),"on-demand large setting");
            }
            Reject<ArgumentException>(()=>Call("setting",new {key="test_api_key",value="dummy"}),"secret field rejected");
            store.PutTranslation("sample","示例");
            Check(store.GetTranslation("sample")=="示例" && store.GetTranslation("unknown")==null,"translation cache");
            store.Remember("sample", Json(new {paperId=id,page=1,text="example",model="offline",target="中文"}));
            store.Remember("sample", Json(new {paperId=id,page=2,text="example",model="offline",target="中文"}));
            store.PutTranslation("sample","示例");
            Check(Call("translationHistory",new {paperId=id}).GetArrayLength()==2,"cache update preserves shared history");
            Check(store.CachedPage(id,1,"sample")==null,"excerpt cache is not a whole page");
            store.Remember("sample",Json(new {paperId=id,page=1,text="example",model="offline",target="中文",kind="page"}));
            store.Remember("sample",Json(new {paperId=id,page=1,text="example",model="offline",target="中文"}));
            Check(store.CachedPage(id,1,"sample")==store.GetTranslation("sample")&&store.CachedPage(id,1,"sample")!=null,"whole page cache survives reusing quote");
            Check(store.CachedPage(id,2,"sample")==null&&store.CachedPage(id,1,"other")==null,"page or glossary mismatch");
            Check(store.CachedPage("other",1,"sample")==null,"page cache is scoped to one paper");
            store.PutTranslation("current","当前");
            store.Remember("current",Json(new {paperId=id,page=1,text="example",model="reader",target="中文",kind="page"}),"medium");
            var oldLog=Call("translationHistory",new {paperId=id}).GetRawText();
            var exactReading=Json(store.ReadingPage(id,1,"example","中文","sample")!);
            Check(exactReading.GetProperty("exact").GetBoolean() && Text(exactReading,"text")=="示例","prefer exact version over newest");
            var priorReading=Json(store.ReadingPage(id,1,"example","中文","different")!);
            Check(!priorReading.GetProperty("exact").GetBoolean() && Text(priorReading,"text")=="当前" &&
                Text(priorReading,"effort")=="medium" && Text(priorReading,"model")=="reader","label prior full-page reading");
            Check(store.ReadingPage(id,2,"example","中文","sample")==null &&
                  store.ReadingPage(id,1,"example","English","current")==null &&
                  store.ReadingPage(id,1,"edited","中文","current")==null &&
                  store.ReadingPage("another",1,"example","中文","current")==null,
                "reject other source, language, paper or excerpt in linked reader");
            Check(Call("translationHistory",new {paperId=id}).GetRawText()==oldLog,"read-only linked history");
            var png=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAE0lEQVR4nGNglXOEI4ao/EI4AgA9KgZ5fipyjAAAAABJRU5ErkJggg==");
            string figure=Figures.Store(dir,png);
            File.WriteAllBytes(Path.Combine(dir,"figures","ignore.png"),png);
            store.Backup(backup);
            Reject<IOException>(()=>store.Backup(backup),"existing backup protected");
            Reject<OperationCanceledException>(()=>store.Backup(backup,new CancellationToken(true),overwrite:true),"cancel backup");
            using var archive=ZipFile.OpenRead(backup);
            Check(archive.Entries.Count==3 && archive.GetEntry("figures/"+figure)!=null && archive.GetEntry("library.sqlite3")!=null &&
                archive.GetEntry("papers/"+id+".pdf")!=null,"backup exact file set");
        }

        using (store = new LibraryStore(dir))
        {
            Check(Call("stats").GetProperty("cleanupPending").GetInt32()==0 &&
                Directory.GetFiles(Path.Combine(dir,"papers")).Length==1,"deferred cleanup on restart");
            Check(Paper(id).GetProperty("page").GetInt32()==2 && Call("notes").GetArrayLength()==2 &&
                Text(Call("library").GetProperty("settings"),"theme")=="night" && store.GetTranslation("sample")=="示例",
                "restart persistence");
            Call("removeNote",new { id=note });
            Check(Call("notes").GetArrayLength()==1,"note removal");
            Call("clearTranslations");
            Check(store.GetTranslation("sample")==null,"clear translations");
            Check(store.ReadingPage(id,1,"example","中文","current")==null,"no linked reading after cache clear");
            Check(Call("translationHistory",new {paperId=id}).GetArrayLength()==0,"clear translations removes history");
            var concurrent = new ConcurrentBag<string>();
            Parallel.For(0,64,new ParallelOptions {MaxDegreeOfParallelism=6},i=>
            {
                switch(i%4)
                {
                    case 0: concurrent.Add(Import(path,"并发").id); break;
                    case 1: Update(id,new {page=1+i%3}); break;
                    case 2: store.PutTranslation("key-"+i,"译文 "+i); break;
                    default: if(Papers().GetArrayLength()!=1) throw new Exception("partial library snapshot"); break;
                }
            });
            Check(concurrent.All(existing=>existing==id) && Call("stats").GetProperty("translations").GetInt32()==16,
                "parallel reads, writes and duplicate imports");
            Call("trash",new { ids=new[]{id} });
            Call("purge",new { ids=new[]{id} });
            Check(Papers().GetArrayLength()==0 && Call("notes").GetArrayLength()==0 &&
                Search("literature").GetArrayLength()==0 && File.Exists(path), "cascade and source preservation");
        }

        var restore = Path.Combine(root,"restore");
        ZipFile.ExtractToDirectory(backup,restore);
        Check(Figures.All(restore).Count()==1,"managed figures restore without foreign files");
        using (store = new LibraryStore(restore))
        {
            Check(Papers().GetArrayLength()==1 && Call("notes").GetArrayLength()==2 && File.Exists(store.PdfPath(id)) &&
                Text(Call("library").GetProperty("settings"),"theme")=="night" && store.GetTranslation("sample")=="示例" &&
                Search("corpus")[0].GetProperty("page").GetInt32()==2,"backup restores independently");
        }
        Console.WriteLine($"Integration checks passed: {checks}");
    }
}
