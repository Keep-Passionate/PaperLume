using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

/// <summary>Explicit batch intake only. No background service or disk polling.</summary>
internal sealed class ZoteroBridge(LibraryStore db,ZoteroTransport api)
{
    record Group(string Id,string Name,string Parent);
    record Inventory(ExchangePaper[] Papers,Group[] Collections);
    record Pair(string Local,string Remote,string Status);
    record Review(string Ticket,string Server,string[] PaperIds,Dictionary<string,Pair> Pairs);
    record Inspection(string Id,string State,string Note,int Attachments,int Same,int Different,int Missing);
    record Result(string Id,string Title,string Key,string Message,bool Error=false);
    readonly SemaphoreSlim gate=new(1,1);
    Review? preview;
    static string Field(JsonElement e,string key)=>e.TryGetProperty(key,out var value)&&value.ValueKind==JsonValueKind.String?value.GetString()?.Trim()??"":"";
    static string[] Ids(JsonElement e)=>e.GetProperty("ids").EnumerateArray().Select(x=>x.GetString()??"").Where(x=>x!="").Distinct().ToArray();

    static ExchangePaper? Map(JsonElement root)
    {
        var item=root.GetProperty("data");
        string Read(string key)=>Field(item,key);
        var id=Field(root,"key");
        if(!ZoteroTransport.ValidKey(id)||Read("itemType") is "attachment" or "note" or "annotation" || Read("title")=="")return null;
        var authors=item.TryGetProperty("creators",out var list)?string.Join("; ",list.EnumerateArray()
            .Where(c=>Field(c,"creatorType")=="author").Select(c=>Field(c,"name") is {Length:>0} name?name:
                (Field(c,"firstName")+" "+Field(c,"lastName")).Trim()).Where(n=>n!="")):"";
        var groups=item.TryGetProperty("collections",out var cols)?cols.EnumerateArray().Select(c=>c.GetString()??"").Where(ZoteroTransport.ValidKey).ToArray():[];
        var doi=Regex.Replace(Read("DOI"),@"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)","",RegexOptions.IgnoreCase);
        if(doi=="")doi=Regex.Match(Read("url")+" "+Read("extra"),@"(?:doi\.org/|doi:\s*)(10\.\d{4,9}/[^\s?#]+)",RegexOptions.IgnoreCase).Groups[1].Value;
        var ax=Regex.Match(string.Join(' ',Read("archiveID"),Read("extra"),Read("url"),doi),
            @"arxiv(?:\.org/(?:pdf|abs)/|\s*[:.]\s*|\s+)([0-9]{4}\.[0-9]{4,5}|[a-z-]+/\d{7})",RegexOptions.IgnoreCase).Groups[1].Value;
        if(ax==""&&Regex.IsMatch(Read("repository")+" "+Read("archive"),@"\barxiv\b",RegexOptions.IgnoreCase))
            ax=Regex.Match(Read("archiveID"),@"^([0-9]{4}\.[0-9]{4,5}|[a-z-]+/\d{7})(?:v\d+)?$",RegexOptions.IgnoreCase).Groups[1].Value;
        var venue=new[]{"proceedingsTitle","conferenceName","publicationTitle","repository","archive"}.Select(Read).FirstOrDefault(x=>x!="")??"";
        int version=root.TryGetProperty("version",out var v)?v.GetInt32():0;
        return new(id,Read("title"),authors,Regex.Match(Read("date"),@"(?:19|20)\d\d").Value,venue,doi,ax,Read("abstractNote"),groups,false,version);
    }

    async Task<Inventory> Fetch(CancellationToken ct)
    {
        var groups=await api.Get("collections?include=data",ct);
        var collections=groups.EnumerateArray().Select(g=>new Group(Field(g,"key"),Field(g.GetProperty("data"),"name"),Field(g.GetProperty("data"),"parentCollection")))
            .Where(g=>ZoteroTransport.ValidKey(g.Id)).ToArray();
        var data=await api.Get("items/top?include=data",ct);
        return new Inventory(data.EnumerateArray().Select(Map).OfType<ExchangePaper>().ToArray(),collections);
    }

    static string Breadcrumb(Group group,Group[] groups)
    {
        var result=group.Name;
        for(int i=0;i<12&&group.Parent!="";i++){
            var parent=groups.FirstOrDefault(g=>g.Id==group.Parent);
            if(parent==null)break;
            result=parent.Name+" / "+result;group=parent;
        }
        return result;
    }

    internal async Task<object> Run(string op,JsonElement args,Action<int,int> progress,CancellationToken ct)
    {
        if(!await gate.WaitAsync(0,ct))throw new InvalidOperationException("另一项 Zotero 操作仍在进行。");
        try{
            var ids=Ids(args);
            if(ids.Length>100)throw new ArgumentException("每次最多处理 100 篇文献。");
            if(op=="zoteroReview"){
                preview=null;
                await api.Connect(ct);
                var remote=await Fetch(ct);
                var local=db.ExchangePapers();
                var destination=new ExchangePaper.Index(ids.Length>0?remote.Papers:local);
                var source=ids.Length==0?remote.Papers:local.Where(p=>ids.Contains(p.Id)&&!p.Trashed).ToArray();
                var ticket=Guid.NewGuid().ToString("N");
                var pairs=new Dictionary<string,Pair>();
                var rows=source.Select(p=>{
                    var match=destination.Find(p);
                    var linked=match.Paper?.Id??"";
                    pairs[p.Id]=ids.Length==0?new Pair(linked,p.Id,match.Status):new Pair(p.Id,linked,match.Status);
                    return new {id=p.Id,title=p.Title,authors=p.Authors,year=p.Year,venue=p.Venue,groups=p.Groups,
                        status=match.Status,zotero=ids.Length==0?p.Id:match.Paper?.Id??"",pdf=p.Pdf};
                }).ToArray();
                var groups=remote.Collections.Select(g=>new {id=g.Id,name=Breadcrumb(g,remote.Collections)}).OrderBy(g=>g.name).ToArray();
                preview=new Review(ticket,api.Server,ids,pairs);
                return new {ticket,rows,groups,total=remote.Papers.Length};
            }
            var review=preview;
            if(review==null||review.Ticket!=Field(args,"ticket")||review.Server!=api.Server||ids.Length==0||ids.Any(i=>!review.Pairs.ContainsKey(i)))
                throw new InvalidOperationException("这份预览已失效，请重新检查。");
            if(op=="zoteroInspect"){
                var inspected=new List<Inspection>();
                foreach(var id in ids){
                    ct.ThrowIfCancellationRequested();
                    progress(inspected.Count,ids.Length);
                    inspected.Add(await Inspect(id,review.Pairs[id],ct));
                }
                progress(ids.Length,ids.Length);
                return new {inspected};
            }
            if(op!="zoteroApply"||ids.Any(i=>review.Pairs[i].Status=="conflict"))
                throw new InvalidOperationException("存在冲突或操作不匹配，请重新检查。");
            bool push=review.PaperIds.Length>0;
            var inventory=await Fetch(ct);
            string group=Field(args,"group"),newGroup=Field(args,"newGroup");
            if(group!=""&&!inventory.Collections.Any(g=>g.Id==group))throw new InvalidOperationException("未找到目标分类，请重新检查。");
            if(newGroup.Length>180||SensitiveText.Detected(newGroup))throw new ArgumentException("请检查分类名称。");
            if(push&&newGroup.Length>0){
                var same=inventory.Collections.Where(g=>g.Parent==group&&g.Name.Equals(newGroup,StringComparison.OrdinalIgnoreCase)).ToArray();
                if(same.Length>1)throw new InvalidOperationException("存在多个同名分类，请直接选择目标。");
                group=same.FirstOrDefault()?.Id??await api.Create("collections",new{name=newGroup,parentCollection=group.Length>0?(object)group:false},ct);
            }
            bool file=args.TryGetProperty("file",out var flag)&&flag.ValueKind==JsonValueKind.True;
            var localItems=db.ExchangePapers();
            var index=new ExchangePaper.Index(inventory.Papers);
            var results=new List<Result>();
            foreach(var id in ids) {
                ct.ThrowIfCancellationRequested();
                progress(results.Count,ids.Length);
                var p=(push?localItems:inventory.Papers).FirstOrDefault(x=>x.Id==id&&!x.Trashed);
                if(p==null){results.Add(new Result(id,"","","条目已移走，未处理。",true));continue;}
                try{
                    results.Add(push?await Push(p,group,file,index,ct):await Pull(p,newGroup,file,inventory,ct));
                }catch(Exception e) when(e is InvalidOperationException or ArgumentException or TimeoutException or InvalidDataException){
                    results.Add(new Result(id,p.Title,push?"":p.Id,e.Message,true));
                    // A rejected authorization or revision conflict must not trigger
                    // more dialogs in the same batch. The next review rechecks IDs.
                    if(push)break;
                }
            }
            progress(results.Count,ids.Length);
            preview=null;
            return new {results,remaining=ids.Length-results.Count};
        }catch(JsonException){throw new InvalidOperationException("本机 Zotero 返回了无法识别的内容。");}
        finally{gate.Release();}
    }

    async Task<JsonElement[]> Attachments(string parent,CancellationToken ct)
    {
        if(!ZoteroTransport.ValidKey(parent))throw new ArgumentException("条目编号无效。");
        var data=await api.Get("items/"+parent+"/children?itemType=attachment&include=data",ct);
        return data.EnumerateArray().Select(x=>x.GetProperty("data")).Where(x=>Field(x,"itemType")=="attachment"&&
            Field(x,"linkMode")!="linked_url"&&(Field(x,"contentType")=="application/pdf"||Field(x,"filename").EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))).ToArray();
    }

    // A read-only preview. It never creates records, grants, or copies.
    async Task<Inspection> Inspect(string id,Pair pair,CancellationToken ct)
    {
        if(pair.Status=="conflict")return new(id,"warning","先核对书目标识",0,0,0,0);
        if(pair.Status=="new")return new(id,"new","另一端没有匹配的书目",0,0,0,0);
        try{
            var local=db.PdfPath(pair.Local);
            var files=await Attachments(pair.Remote,ct);
            if(files.Length==0)return new(id,"none",local==null?"两端均无 PDF":"只有研光有 PDF",0,0,0,0);
            int same=0,different=0,missing=0;
            foreach(var pdf in files){
                ct.ThrowIfCancellationRequested();
                try{
                    var path=await api.LocalPath(Field(pdf,"key"),ct);
                    if(local!=null){
                        if(await EqualFiles(local,path,ct))same++;
                        else different++;
                    }
                }catch(Exception ex) when(ex is InvalidOperationException or IOException or UnauthorizedAccessException){missing++;}
            }
            var parts=new List<string>();
            if(local==null)parts.Add("研光无 PDF");
            if(same>0)parts.Add(same+" 份相同");
            if(different>0)parts.Add(different+" 份不同");
            if(local==null&&files.Length>missing)parts.Add("Zotero 可读 "+(files.Length-missing)+" 份");
            if(missing>0)parts.Add(missing+" 份暂不可读");
            var state=files.Length>1||missing>0||different>0?"warning":same>0?"same":"none";
            return new(id,state,string.Join(" · ",parts),files.Length,same,different,missing);
        }catch(Exception ex) when(ex is InvalidOperationException or IOException or UnauthorizedAccessException or TimeoutException){
            return new(id,"warning","附件暂时无法比对，未作改动",0,0,0,0);
        }
    }

    async Task<Result> Pull(ExchangePaper p,string group,bool file,Inventory inventory,CancellationToken ct)
    {
        var groups=group!=""?[group]:inventory.Collections.Where(g=>p.Groups.Contains(g.Id))
            .Select(g=>Breadcrumb(g,inventory.Collections)).Where(g=>g.Length is >0 and <=500).ToArray();
        var saved=db.ImportExchange(p,groups);
        var message=saved.duplicate?"复用研光条目":"已加入研光";
        if(file){
            var existing=db.PdfPath(saved.id);
            var pdfs=await Attachments(p.Id,ct);
            if(pdfs.Length>1)return new Result(p.Id,p.Title,p.Id,message+"。多份 PDF 需手动核对，未自动附加。",true);
            if(pdfs.Length==1){
                var path=await api.LocalPath(Field(pdfs[0],"key"),ct);
                if(existing!=null){
                    if(!await EqualFiles(existing,path,ct))return new Result(p.Id,p.Title,p.Id,message+"。PDF 内容存在差异，已保留两端文件。",true);
                    message+="，PDF 已存在";
                }else{db.ImportPdf(path,null,saved.id);message+="，已附加 PDF";}
            }else message+="，未找到 PDF";
        }
        return new Result(p.Id,p.Title,p.Id,message);
    }

    internal static object Metadata(ExchangePaper p,string group)
    {
        var authors=Regex.Split(p.Authors,@"\s*(?:;|；|\s+and\s+)\s*").Where(n=>n.Trim()!="").Select(n=>new {creatorType="author",name=n.Trim()}).ToArray();
        var venue=p.Venue.Trim();
        bool conference=Regex.IsMatch(venue,@"\b(?:ACL|NAACL|EACL|AACL|COLING|EMNLP|AAAI|IJCAI|ICML|COLM|ICLR|NeurIPS|NIPS|KDD|WSDM|CIKM|SIGIR|SIGMOD|WWW|CHI|ICCV|ICRA|CVPR|ECCV|DAC|ICASSP|conference|symposium|proceedings|workshop)\b|会议",RegexOptions.IgnoreCase);
        bool preprint=!conference&&(Regex.IsMatch(venue,@"\b(?:arXiv|bioRxiv|medRxiv|preprint)\b|预印本",RegexOptions.IgnoreCase)||(venue==""&&p.Preprint!=""));
        bool journal=!conference&&!preprint&&Regex.IsMatch(venue,@"\b(?:journal|transactions|letters|review|nature|science|TACL|TMLR|TKDE|TPAMI|JMLR|PLOS|IEEE Access|Information Processing & Management)\b|学报|期刊|杂志",RegexOptions.IgnoreCase);
        string type=conference?"conferencePaper":preprint?"preprint":journal?"journalArticle":"document";
        var data=new Dictionary<string,object>{
          ["itemType"]=type,["title"]=p.Title,["creators"]=authors,["date"]=p.Year,
          ["abstractNote"]=p.Summary,
          ["collections"]=group!=""?new[]{group}:Array.Empty<string>()
        };
        if(conference)data["proceedingsTitle"]=venue;
        else if(preprint){
            data["repository"]=venue.Length>0?venue:"arXiv";
            if(p.Preprint!="")data["archiveID"]=p.Preprint;
        }else if(journal)data["publicationTitle"]=venue;
        else if(venue!="")data["publisher"]=venue;
        if(p.Doi!="")data["DOI"]=p.Doi;
        if(p.Arxiv!="")data["extra"]="arXiv: "+p.Arxiv;
        if(p.Identifier!="")data["url"]="https://doi.org/"+p.Identifier;
        else if(p.Preprint!="")data["url"]="https://arxiv.org/abs/"+p.Preprint;
        if(SensitiveText.Detected(JsonSerializer.Serialize(data)))throw new ArgumentException("书目字段疑似含有凭据，已停止。");
        return data;
    }

    async Task<Result> Push(ExchangePaper p,string group,bool file,ExchangePaper.Index index,CancellationToken ct)
    {
        var found=index.Find(p);
        if(found.Status=="conflict")return new Result(p.Id,p.Title,found.Paper?.Id??"","存在多个候选或标识冲突。请先核对，未写入。",true);
        string key,message;
        if(found.Paper is {} existing){
            key=existing.Id;message="复用 Zotero 条目";
            if(group.Length>0&&!existing.Groups.Contains(group)){
                await api.AddMembership(existing,group,ct);
                message+="，已补充分类";
            }
        }else{
            key=await api.Create("items",Metadata(p,group),ct);
            message="已加入 Zotero";
            index.Add(p with{Id=key,Groups=group!=""?[group]:[]});
        }
        if(file && p.Pdf && db.PdfPath(p.Id) is string path){
            var pdfs=await Attachments(key,ct);
            if(pdfs.Length>0){
                if(pdfs.Length>1)return new Result(p.Id,p.Title,key,message+"。多份 PDF 需手动核对，均未改动。",true);
                try{
                    var old=await api.LocalPath(Field(pdfs[0],"key"),ct);
                    if(!await EqualFiles(old,path,ct))
                        return new Result(p.Id,p.Title,key,message+"。PDF 内容存在差异，已保留两端文件。",true);
                    message+="，PDF 已存在";
                }catch(InvalidOperationException){return new Result(p.Id,p.Title,key,message+"。已有 PDF 记录，无法核实本机文件，未重复上传。",true);}
            }else{
                const string name="Article.pdf";
                var attachment=await api.Create("items",new {itemType="attachment",linkMode="imported_file",parentItem=key,
                    title="PDF",filename=name,contentType="application/pdf"},ct);
                await api.Upload(attachment,path,name,ct);
                message+="，已附加 PDF";
            }
        }
        return new Result(p.Id,p.Title,key,message);
    }

    static async Task<bool> EqualFiles(string a,string b,CancellationToken ct)
    {
        if(new FileInfo(a).Length!=new FileInfo(b).Length)return false;
        await using var first=File.OpenRead(a);
        await using var second=File.OpenRead(b);
        var left=await System.Security.Cryptography.SHA256.HashDataAsync(first,ct);
        var right=await System.Security.Cryptography.SHA256.HashDataAsync(second,ct);
        return left.SequenceEqual(right);
    }
}
