using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // A tool may submit a named PDF from the dedicated inbox. It cannot browse
    // the filesystem, request arbitrary URLs, or read another workspace's data.
    private record Incoming(string Fingerprint,int Pages,List<string> Text);
    public string Inbox => Path.Combine(Path.GetDirectoryName(_db)!,"inbox");
    static string TitleLetters(string title) =>
        Regex.Replace(title.Normalize(NormalizationForm.FormKC).ToLowerInvariant(),@"[^\p{L}\p{Nd}]+","");
    Incoming StagePaper(string name,string staged,string title,string digest,bool supplement=false)
    {
        if(!Regex.IsMatch(name,@"\A[\p{L}\p{Nd}_][\p{L}\p{Nd}_ .()\-]{0,170}\.pdf\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant)||
            name!=Path.GetFileName(name)||name.Contains("..")||Regex.IsMatch(name,@"(?i)^(nul|con|aux|prn|lpt\d|com\d)\."))
            throw new ArgumentException("仅支持收件目录内的 PDF 文件名。");
        var path=Path.Combine(Inbox,name);
        if(!File.Exists(path))throw new ArgumentException("未在研光收件目录中找到此 PDF。");
        RejectReparse(Inbox);
        RejectReparse(path);
        RejectReparse(_pdfDir);
        if(new FileInfo(path).Length>100L*1024*1024)
            throw new ArgumentException("超过 100 MB 的文档请在研光窗口中导入。");
        var hash=CopyAndHash(path,staged);
        if(digest!=""&&!hash.Equals(digest,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("PDF 指纹与预期不一致。");
        using var pdf=PdfDocument.Open(staged,new ParsingOptions{SkipMissingFonts=true,UseLenientParsing=true});
        if(pdf.NumberOfPages is <1 or >2000)throw new ArgumentException("请在研光中手工核对超长或无页文档。");
        var first=NormalizePage(ContentOrderTextExtractor.GetText(pdf.GetPage(1),true));
        var key=TitleLetters(title);
        if(key.Length<4 || !TitleLetters(first).Contains(key,StringComparison.Ordinal))
            throw new ArgumentException("PDF 首页没有匹配题名。请核对版本，扫描件可在研光中手动挂接。");
        if(supplement)return new Incoming(hash,pdf.NumberOfPages,[]);
        var texts=new List<string>{first};
        if(pdf.NumberOfPages<=160){
            int size=first.Length;
            for(int i=2;i<=pdf.NumberOfPages;i++){
                var text=NormalizePage(ContentOrderTextExtractor.GetText(pdf.GetPage(i),true));
                size+=text.Length;
                if(size>3_000_000)break;
                texts.Add(text);
            }
        }
        if(texts.Count!=pdf.NumberOfPages)texts.Clear();
        return new Incoming(hash,pdf.NumberOfPages,texts);
    }

    object WorkspaceImport(JsonElement a)
    {
        string project=Read(s=>CheckProject(s,a));
        if(Read(s=>Replay(s,a,project)) is {} reply)return reply;
        string title=Need(a,"title",1400),file=Str(a,"file",190);
        string url=PublicLink(a,"url"),doi=Doi(Str(a,"doi",300)),arxiv=Arxiv(Str(a,"arxiv",120));
        if(doi!=""&&!Regex.IsMatch(doi,@"\A10\.[0-9]{4,9}/\S+\z"))throw new ArgumentException("请核对 DOI。");
        if(arxiv!=""&&!Regex.IsMatch(arxiv,@"\A(?:[0-9]{4}\.[0-9]{4,5}|[a-zA-Z.-]+/[0-9]{7})\z"))throw new ArgumentException("请核对 arXiv 编号。");
        if(url==""&&doi==""&&arxiv=="")throw new ArgumentException("需要一个可核对的论文来源。");
        if(url=="")url=doi!=""?"https://doi.org/"+doi:"https://arxiv.org/abs/"+arxiv;
        var code=Need(a,"code",80);
        var summary=Need(a,"summary",4500);
        var edition=Str(a,"edition",600);
        var provenance=Str(a,"provenance",900);
        var collections=Strings(a,"collections",120);
        var tags=Strings(a,"tags",100).Prepend(code).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        var focus=Strings(a,"focus",600);
        if(collections.Length>20||tags.Length>24||focus.Length>12)throw new ArgumentException("请精简标签、分组或阅读提示。");
        var metadata=JsonValueOf(new{
            title,authors=Str(a,"authors",12000),year=Str(a,"year",32),venue=Str(a,"venue",250),doi,arxiv,
            @abstract=summary,collections,tags});
        var position=Int(a,"position",0,0);
        var jumps=new List<object>();
        var pages=new List<int>();
        if(a.TryGetProperty("jumps",out var prompts)){
            if(prompts.ValueKind!=JsonValueKind.Array||prompts.GetArrayLength()>25)throw new ArgumentException("导读页码最多 25 个。");
            foreach(var prompt in prompts.EnumerateArray()){
                int page=Int(prompt,"page",0);
                if(page<=0)throw new ArgumentException("请为精读提示填写正整数页码。");
                pages.Add(page);
                jumps.Add(new{page,comment=Need(prompt,"comment",800)});
            }
        }
        Dictionary<string,string> dimensions=new();
        string[] keys=["研究问题","方法与证据单元","对照基线","数据与指标","成本与局限"];
        if(a.TryGetProperty("criteria",out var criteria)){
            if(criteria.ValueKind!=JsonValueKind.Object)throw new ArgumentException("比较内容格式无效。");
            foreach(var pair in criteria.EnumerateObject()){
                if(!keys.Contains(pair.Name))throw new ArgumentException("请使用横向对照表中的维度。");
                dimensions[pair.Name]=Need(criteria,pair.Name,1200);
            }
        }

        var staged=Path.Combine(_pdfDir,"."+NewId()+".part");
        string? created=null;
        try{
            // Stage, compare the title, hash and parse without a write lock. A
            // short transaction then publishes paper, guide, index and receipt.
            var incoming=file!=""?StagePaper(file,staged,title,Str(a,"sha256",64)):null;
            return Write<object>(s=>{
                if(Replay(s,a,project) is {} cached)return cached;
                var matching=Match(s,title,doi,arxiv,Str(a,"year",32),Str(a,"authors",12000));
                var exact=s.List("SELECT id FROM papers WHERE titleKey=@0 AND autoTitle=0",r=>r.GetString(0),TitleKey(title));
                if(exact.Any(id=>matching==null||id!=matching))
                    throw new InvalidOperationException("同名论文存在版本或标识差异，未重复入库。请先核对。");
                if(matching!=null){
                    var old=Get(s,matching);
                    if(old.deletedAt!="")throw new InvalidOperationException("匹配到回收站的论文，请先在本机恢复。");
                    if(old.title!=old.doi&&old.title!=old.arxiv&&TitleLetters(title)!=TitleLetters(old.title))
                        throw new InvalidOperationException("同一文献标识对应不同题名，请确认版本。");
                }
                var added=AddEntry(s,metadata);
                var id=added.id;
                var p=Get(s,id);
                var attached=false;
                int count=p.pages;
                if(incoming!=null){
                    if(s.Number("SELECT 1 FROM paper_resources WHERE fingerprint=@0",incoming.Fingerprint)==1)
                        throw new InvalidOperationException("此文件已作为补充资料保存，不能用作正文。");
                    var prior=s.Text("SELECT id FROM papers WHERE fingerprint=@0",incoming.Fingerprint);
                    if(prior!=null&&prior!=id)throw new InvalidOperationException("同一 PDF 已属于其他题录，请先核对。");
                    if(p.hasPdf&&prior!=id)throw new InvalidOperationException("已存在不同版本的 PDF，没有替换原件。");
                    if(!p.hasPdf||!File.Exists(ManagedPath(id))){
                        var destination=ManagedPath(id);
                        if(File.Exists(destination))throw new IOException("文献目录中有同名文件。");
                        File.Move(staged,destination);
                        created=destination;
                        attached=true;
                        count=incoming.Pages;
                        s.Run("UPDATE papers SET fingerprint=@1,pages=@2,indexState=@3,indexError='' WHERE id=@0",
                            id,incoming.Fingerprint,count,incoming.Text.Count>0?"indexed":"pending");
                        s.Run("DELETE FROM body WHERE paperId=@0",id);
                        int page=0;
                        foreach(var line in incoming.Text)
                            s.Run("INSERT INTO body(paperId,page,text) VALUES(@0,@1,@2)",id,++page,line);
                        var cleaned=p.tags.Where(t=>t!="待补全文").ToArray();
                        s.Run("UPDATE papers SET tags=@1 WHERE id=@0",id,JsonText(cleaned));
                    }
                }
                if(pages.Any(n=>n>count))throw new ArgumentException("精读页码超出当前版本的 PDF，未导入。");
                var guides=CatalogObject(s,"graph.catalog");
                if(guides.Any(it=>it.Key!=id&&string.Equals(it.Value?["code"]?.ToString(),code,StringComparison.OrdinalIgnoreCase)))
                    throw new InvalidOperationException("该简名已由其他文献使用，请换一个。");
                int rank=guides.Select(it=>it.Value?["rank"]?.GetValue<int>()??0).DefaultIfEmpty().Max()+1;
                if(guides[id] is not JsonObject existing){
                    guides[id]=JsonSerializer.SerializeToNode(new{rank,code,url,edition,provenance,focus,jumps,summary},DeskJson);
                }else{
                    // Never discard a previous guide during a retry or a cross-project import.
                    if((existing["jumps"] as JsonArray)?.Count is not >0 && jumps.Count>0)
                        existing["jumps"]=JsonSerializer.SerializeToNode(jumps,DeskJson);
                    if((existing["focus"] as JsonArray)?.Count is not >0 && focus.Length>0)
                        existing["focus"]=JsonSerializer.SerializeToNode(focus,DeskJson);
                    if(existing["summary"]==null)existing["summary"]=summary;
                    if(attached){existing["edition"]=edition;existing["url"]=url;}
                }
                CatalogWrite(s,"graph.catalog",guides);
                if(dimensions.Count>0){
                    var values=CatalogObject(s,"graph.criteria");
                    if(values[id]==null)values[id]=new JsonObject();
                    foreach(var pair in dimensions)if(values[id]![pair.Key]==null)values[id]![pair.Key]=pair.Value;
                    CatalogWrite(s,"graph.criteria",values);
                }
                LinkPaper(s,project,id,position);
                var brief=a.TryGetProperty("brief",out var prompt)?SaveReadingPrompt(s,project,id,prompt):null;
                return Receipt(s,a,project,new{project,paper=id,duplicate=added.duplicate,attached,pages=count,brief,
                    hasPdf=p.hasPdf||attached,code,guidePages=guides[id]?["jumps"]?.AsArray().Count??0,link="paperlume://paper/"+id});
            });
        }catch{
            if(created!=null&&File.Exists(created))File.Delete(created);
            throw;
        }finally{
            if(File.Exists(staged))File.Delete(staged);
        }
    }

    // Some embedded fonts cause adjacent words to lose their spaces. Keep all
    // characters and pre-existing word boundaries, and retain the actual match.
    internal static string? QuotedLine(string pageText,string quote)
    {
        string text=NormalizePage(pageText),expected=NormalizePage(quote);
        if(expected.Length is <12 or >520)return null;
        var exact=text.IndexOf(expected,StringComparison.OrdinalIgnoreCase);
        if(exact>=0)return text.Substring(exact,expected.Length);
        if(expected.Length<30||expected.Count(c=>c==' ')<3||!Regex.IsMatch(text,"[A-Za-z]{20}"))return null;
        string compact=expected.Replace(" ","");
        if(compact.Length<24)return null;
        int at=0,scanned=0;
        var words=expected.Split(' ');
        while(at<text.Length&&scanned++<12000){
            at=text.IndexOf(words[0],at,StringComparison.OrdinalIgnoreCase);
            if(at<0)return null;
            var end=at+words[0].Length;
            int removed=0;
            for(int i=1;i<words.Length;i++){
                if(end<text.Length&&text[end]==' ')end++;
                else removed++;
                if(!text.AsSpan(end).StartsWith(words[i],StringComparison.OrdinalIgnoreCase))break;
                end+=words[i].Length;
                if(i!=words.Length-1||removed<2)continue;
                var raw=text[at..end];
                if(Regex.IsMatch(raw,"[A-Za-z]{20}"))return raw;
            }
            at++;
        }
        return null;
    }

    static object AddRelation(Session s,JsonElement a,string project)
    {
        var from=Id(a,"from");
        var to=Id(a,"to");
        if(from==to)throw new ArgumentException("请选择两篇不同的论文。");
        RequirePaper(s,project,from);
        RequirePaper(s,project,to);
        var basis=Need(a,"basis",1000);
        var kind=Need(a,"kind",20);
        var edges=CatalogArray(s,"graph.edges");
        bool old=edges.OfType<JsonObject>().Any(e=>e["kind"]?.ToString()==kind&&(
            e["from"]?.ToString()==from&&e["to"]?.ToString()==to||
            kind=="compare"&&e["from"]?.ToString()==to&&e["to"]?.ToString()==from));
        if(old)return new{project,from,to,kind,duplicate=true};
        if(kind=="cite"){
            var page=Int(a,"page",0);
            string quote=Need(a,"quote",520);
            var text=s.Text("SELECT text FROM body WHERE paperId=@0 AND page=@1",from,page)??"";
            var match=QuotedLine(text,quote);
            if(match==null)
                throw new InvalidOperationException("原页没有匹配的引文，未添加引用。横向比较请使用 compare。");
            var indexedQuote=match.Equals(NormalizePage(quote),StringComparison.OrdinalIgnoreCase)?null:match;
            edges.Add(JsonSerializer.SerializeToNode(new{from,to,basis,kind,page,quote,indexedQuote,origin="manual"},DeskJson));
        }else if(kind=="compare"){
            edges.Add(JsonSerializer.SerializeToNode(new{from,to,basis,kind,origin="curated"},DeskJson));
        }else throw new ArgumentException("请选择引用或对照关系。");
        CatalogWrite(s,"graph.edges",edges);
        return new{project,from,to,kind,duplicate=false};
    }
}
