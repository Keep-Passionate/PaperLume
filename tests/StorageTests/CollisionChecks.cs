using PaperLume;
using System.Text.Json;

internal static class CollisionChecks
{
    internal static int Run(string dir)
    {
        using var store = new LibraryStore(dir);
        int count=0;
        void Check(bool ok,string label)
        {
            if (!ok) throw new Exception("FAIL: "+label);
            ++count;
        }
        void Refuse(Action action,string label)
        {
            try { action(); }
            catch (InvalidOperationException) { ++count;return; }
            throw new Exception("Not rejected: "+label);
        }
        JsonElement Call(string op,object args) => JsonSerializer.SerializeToElement(store.Handle(op,JsonSerializer.SerializeToElement(args)));
        LibraryStore.ImportResult Add(object entry) => (LibraryStore.ImportResult)store.Handle("addEntry",JsonSerializer.SerializeToElement(new {entry}));
        JsonElement Papers()=>Call("library",new{}).GetProperty("papers");
        string Fetch(string key)=>Call("getSetting",new {key}).GetString()!;
        void Set(string key,string value)=>Call("setting",new {key,value});
        JsonElement Parsed(string key)=>JsonSerializer.Deserialize<JsonElement>(Fetch(key));

        const string title="A long identical academic paper title about evidence preservation";
        var a=Add(new {title,authors="Test Author A",year="2023", doi="10.1200/ALPHA",arxiv="2301.00001"}).id;
        var b=Add(new {title,authors="Test Author B",year="2023"}).id;
        Check(a!=b,"long title with different known authors must not merge");
        Check(Add(new {title,authors="test author b",year="2023"}).id==b,"matching author isolates the correct title");
        var c=Add(new {title="Single identifier",arxiv="2301.00003",authors="Third Researcher",year="2023"}).id;
        var d=Add(new {title="Review study",doi="10.1200/delta",authors="Fourth Researcher",year="2025"}).id;
        var snapshot=Papers().GetRawText();
        Refuse(()=>Add(new {title="Invalid mixed entry",doi="doi:10.1200/alpha",arxiv="arXiv:2301.00003v3",notes=new[]{"wrong"}}),
            "DOI and arXiv point to two different records");
        Refuse(()=>Add(new {title,doi="10.1200/ALPHA",arxiv="2301.09999"}),"known DOI conflicts with another arXiv number");
        Refuse(()=>Add(new {title,doi="10.1200/other",arxiv="2301.00001"}),"known arXiv number conflicts with another DOI");
        Check(Papers().GetRawText()==snapshot && Call("notes",new{}).GetArrayLength()==0,"identifier conflict did not mutate storage");
        Check(Add(new {title,doi="10.1200/alpha",arxiv="https://arxiv.org/pdf/2301.00001v2.pdf"}).id==a,
            "both identifiers resolve to one entry");
        Call("update",new {id=b, patch=new {doi="10.1200/delta"}});
        Refuse(()=>Add(new {title,doi="10.1200/delta"}),"ambiguous DOI already shared by two library records");

        foreach (var id in new[]{a,b,c,d})
        {
            Set("mind."+id,"mind-"+id);
            Set("draft."+id,"draft-"+id);
        }
        Set("theme","testing");
        var data=new Dictionary<string,object>
        {
            [a]=new{note="private notes A"}, [b]=new{note="private notes B"},
            [c]=new{note="保留中文",tags=new[]{"C","D"}}, [d]=new{note="kept D",score=4}
        };
        var graph=JsonSerializer.Serialize(data);
        Set("graph.catalog",graph);
        Set("graph.criteria",graph);
        Set("graph.edges",JsonSerializer.Serialize(new[]
        {
            new {from=a,to=b,kind="compare",basis="private edges"},
            new {from=b,to=c,kind="cite",basis="private edges"},
            new {from=d,to=a,kind="cite",basis="private edges"},
            new {from=c,to=d,kind="compare",basis="preserved"},
            new {from=d,to=c,kind="cite",basis="preserved reversed"}
        }));
        var batch=new {ids=new[]{a,b}};
        Call("trash",batch);
        Check(Fetch("mind."+a)=="mind-"+a && Fetch("draft."+a)=="draft-"+a &&
            Parsed("graph.edges").GetArrayLength()==5,"trash is reversible");
        Refuse(()=>Add(new {title,doi="10.1200/ALPHA",arxiv="2301.00003"}),"identifier conflict in trash does not auto-restore");
        Check(Papers().EnumerateArray().Count(p=>p.GetProperty("deletedAt").GetString()!="")==2,"trashed entries remain in trash");
        var good=Fetch("graph.edges");
        Set("graph.edges","[broken");
        Refuse(()=>Call("purge",batch),"invalid graph blocks partial purge");
        Check(Papers().GetArrayLength()==4 && Fetch("mind."+a)!="" && Fetch("draft."+b)!="" &&
            Fetch("graph.catalog")==graph && Fetch("graph.criteria")==graph,"invalid graph rolled back every deletion");
        Set("graph.edges",good);
        Call("purge",batch);
        Check(Papers().GetArrayLength()==2,"multi-article purge");
        foreach (string prefix in new[]{"mind.","draft."})
        {
            Check(Fetch(prefix+a)=="" && Fetch(prefix+b)=="" && Fetch(prefix+c)!="" && Fetch(prefix+d)!="","remove exact "+prefix+" settings");
        }
        foreach (string key in new[]{"graph.catalog","graph.criteria"})
        {
            var clean=Parsed(key);
            Check(!clean.TryGetProperty(a,out _) && !clean.TryGetProperty(b,out _) &&
                clean.GetProperty(c).GetProperty("note").GetString()=="保留中文" &&
                clean.GetProperty(d).GetProperty("score").GetInt32()==4,"only removed keys missing in "+key);
        }
        var edges=Parsed("graph.edges");
        Check(edges.GetArrayLength()==2 && edges[0].GetProperty("from").GetString()==c &&
            edges[1].GetProperty("to").GetString()==c &&
            edges[1].GetProperty("basis").GetString()=="preserved reversed","remove incoming and outgoing links only");
        Check(Fetch("theme")=="testing","unrelated setting remains");
        return count;
    }
}
