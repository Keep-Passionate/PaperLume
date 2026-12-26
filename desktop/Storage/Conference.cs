using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // Only main proceedings with a matching paper identifier, venue and
    // title on the local first page can contribute text-layer excerpts.
    internal object LocalExamples(string section,string query,CancellationToken ct)
    {
        var sources=Read(sql=>sql.List("""
            SELECT p.id,p.title,p.venue,p.doi,b.text FROM papers p JOIN body b ON b.paperId=p.id
            WHERE b.page=1 AND p.deletedAt='' AND p.doi LIKE '10.18653/%'
            ORDER BY p.openedAt DESC,p.year DESC LIMIT 500
            """,r=>new {id=r.GetString(0),title=r.GetString(1),venue=r.GetString(2),doi=r.GetString(3),first=r.GetString(4)}));
        var terms=Conference.Terms(query);
        List<Conference.Example> cards=[];
        foreach(var p in sources){
            ct.ThrowIfCancellationRequested();
            var key=Conference.FromDoi(p.doi,p.venue);
            if(key==null || !Conference.Matches(p.title,p.first)) continue;
            var pages=Read(s=>s.List("SELECT page,text FROM body WHERE paperId=@0 AND page<=18 ORDER BY page",
                r=>(r.GetInt32(0),r.GetString(1)),p.id));
            var article=new Conference.Article(key,p.title,p.venue.ToUpperInvariant()+" "+key[..4],"","");
            var excerpts=Conference.Pick(article,pages,section,terms,p.id,ct);
            if(excerpts.Count>0)cards.Add(excerpts[0]);
            if(cards.Count>=50)break;
        }
        return cards.OrderByDescending(x=>x.Score).Take(12).ToArray();
    }

    internal static List<(int,string)> ExtractProceedingsPages(byte[] bytes,CancellationToken ct)
    {
        List<(int,string)> pages=[];
        try {
            using var pdf=PdfDocument.Open(bytes,new ParsingOptions{SkipMissingFonts=true,UseLenientParsing=true});
            for(int i=1;i<=Math.Min(18,pdf.NumberOfPages);i++){
                ct.ThrowIfCancellationRequested();
                var raw=ContentOrderTextExtractor.GetText(pdf.GetPage(i),true);
                if(raw.Length<=120000)pages.Add((i,NormalizePage(raw)));
            }
        }catch(OperationCanceledException){throw;}
        catch(Exception){throw new InvalidDataException("官方 PDF 暂时无法提取文字，仍可跳转查看原文。");}
        return pages;
    }
}

/// <summary>
/// Official sources include ACL Anthology, PMLR and NeurIPS. Search
/// words, excerpts, draft contents and keys never appear in a request URL.
/// </summary>
internal sealed partial class Conference(string dataRoot,HttpClient? client=null)
{
    internal record Article(string Key,string Title,string Venue,string Authors,string Abstract,string? Url=null,string? Pdf=null);
    internal record Example(string Key,string Title,string Venue,string Authors,string Excerpt,int Page,string LocalId,string Move,int Score,string? Url=null,string? Pdf=null);
    static readonly HttpClient Http=new(new SocketsHttpHandler{AllowAutoRedirect=false,UseCookies=false,
        AutomaticDecompression=DecompressionMethods.All,ConnectTimeout=TimeSpan.FromSeconds(10)})
        {Timeout=Timeout.InfiniteTimeSpan};
    readonly ConcurrentDictionary<string,Article[]> volumes=new();
    readonly SemaphoreSlim fetch=new(1,1);
    static readonly Regex PaperId=new(@"^(20(?:2[0-6]))\.(acl-(?:long|short|main)|emnlp-main|naacl-(?:long|short|main))\.([1-9][0-9]{0,4})\z");
    static readonly Regex VolumeId=new(@"^202[0-6]\.(acl|emnlp|naacl)\z");
    static readonly HashSet<string> Tracks=["acl-long","acl-short","acl-main","emnlp-main","naacl-long","naacl-short","naacl-main"];
    static readonly Regex Words=new(@"[a-zA-Z][a-zA-Z0-9]{2,}");
    static readonly Regex Space=new(@"\s+");
    static readonly Regex Boundary=new(@"(?<=[.!?])\s+(?=[A-Z]|\d+\b|w/o\b|[•▪])");
    static readonly Regex SplitHeading=new(@"(?:^| )(?:(?:\d{1,2}(?:\.\d{1,2})?)\s+)?(?:Abstract|Introduction|Background|Related Work|Methodology|Experiments|Conclusion|Conclusions|Limitations)\s+");
    static readonly Regex ReferencesStart=new(@"(?:^|\s)(?:REFERENCES|References|BIBLIOGRAPHY|Bibliography)(?:\s|$|(?=\[\d))");
    static readonly Regex HeadingPrefix=new(@"^(?:\d+(?:\.\d+)? )?(?:[A-Z][A-Za-z0-9\-]+ ){1,5}(?=(?:We|Here|Let|Our|In this|The proposed|To (?:evaluate|address|test|train|assess|solve))\b)");
    static readonly Regex InvalidSentence=new(@"(?:@|(?:^| )w/o\b|^Removes? (?:the|a|an) |\b(?:19|20)\d\d\.\s+[A-Z]|https?:|www\.|\.com\b|\b(?:Proceedings of the|arXiv|et al\.|Copyright|Appendix [A-Z]|Table \d+|Figure \d+)\b|[{}=<>∑∫]|(?:\S{34,}))");
    static readonly HashSet<string> Stop=["the","for","with","from","and","this","that","use","using","can","our","are","has","its","into","results","how","show","these","paper","study","have","which","that","based","method","approach","where","new","their","been","not","also","propose","used","will","when","model","models"];
    static readonly Dictionary<string,string> Chinese=new(){
        ["检索"]="retrieval",["生成"]="generation",["重排"]="reranking",["推理"]="reasoning",["问答"]="answering",
        ["知识"]="knowledge",["多跳"]="multi-hop",["压缩"]="compression",["评估"]="evaluation",["查询"]="query",["证据"]="evidence",
        ["文档"]="document",["图像"]="image",["分类"]="classification",["摘要"]="summarization",["翻译"]="translation",["训练"]="training",
        ["注意力"]="attention",["学习"]="learning",["鲁棒"]="robust",["安全"]="safety",["智能体"]="agent",["幻觉"]="hallucination",
        ["多模态"]="multimodal",["对话"]="dialogue",["嵌入"]="embedding",["推荐"]="recommendation",["数据集"]="dataset",["增强"]="augmented"
    };

    internal static string? FromDoi(string value,string venue)
    {
        var id=Regex.Replace(value.Trim().ToLowerInvariant(),@"^10\.18653/(?:v1/)?","");
        var match=PaperId.Match(id);
        return match.Success && value.StartsWith("10.18653/") &&
            match.Groups[2].Value.Split('-')[0].Equals(venue.Trim(),StringComparison.OrdinalIgnoreCase) ? id:null;
    }
    internal static string[] Terms(string query)
    {
        if(query.Length>9000)throw new ArgumentException("检索内容过长。");
        return Words.Matches(query.ToLowerInvariant()).Select(x=>x.Value)
            .Concat(Chinese.Where(x=>query.Contains(x.Key)).Select(x=>x.Value))
            .Where(x=>!Stop.Contains(x)).Distinct().Take(16).ToArray();
    }
    internal static bool Matches(string title,string text)
    {
        static string Clean(string s)=>new string(s.Normalize(NormalizationForm.FormKC).Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
        var name=Clean(title);
        return name.Length>=8 && Clean(text[..Math.Min(text.Length,2400)]).Contains(name);
    }

    static (string move,int strength) Move(string text,string section)
    {
        string move=text.ToLowerInvariant() switch {
            string t when Regex.IsMatch(t,@"\b(limitations?|restricted|future work|remains? unclear|cannot generalize)\b")=>"边界",
            string t when Regex.IsMatch(t,@"\b(however|despite|struggle|yet|challenge|difficult|suffer|unable|overlook|unclear|fail|gap)\b")=>"问题",
            string t when Regex.IsMatch(t,@"\b(results? (?:show|suggest|indicate)|outperforms?|improves?|we (?:find|observe)|gains?|achieves?)\b")=>"结果",
            string t when Regex.IsMatch(t,@"\b(evaluat\w*|compare|benchmark|experiment\w*|dataset\w*|ablation\w*)\b")=>"实验",
            string t when Regex.IsMatch(t,@"\b(we (?:propose|introduce|present|develop|design)|our (?:model|method|approach)|consists? of|first,? we)\b")=>"方法",
            string t when Regex.IsMatch(t,@"\b(prior|previous|previously|existing|recent|most|typically|commonly)\b")=>"文献",
            _=>"背景"
        };
        string target=section switch {"method"=>"方法","results"=>"结果","experiment"=>"实验","related"=>"文献","limits"=>"边界","intro"=>"问题",_=>""};
        return (move,move==target?26:move=="背景"?0:3);
    }

    internal static List<Example> Pick(Article article,List<(int Page,string Text)> pages,string section,string[] terms,string localId,CancellationToken ct)
    {
        List<Example> pool=[];
        var titleHits=terms.Count(v=>article.Title.Contains(v,StringComparison.OrdinalIgnoreCase));
        foreach(var (page,input) in pages) {
            ct.ThrowIfCancellationRequested();
            var text=input;
            if(page==1 && input.Length>600) {
                int first=text.IndexOf("Abstract ",StringComparison.Ordinal);
                if(first>=0)text=text[(first+9)..];
            }
            var last=ReferencesStart.Match(text);
            if(last.Success)text=text[..last.Index];
            foreach(var sentence in Boundary.Split(SplitHeading.Replace(text,". "))) {
                var line=HeadingPrefix.Replace(sentence.Trim().TrimEnd('.').Trim(),"");
                if(line.Length is <32 or >256 || !char.IsAsciiLetterUpper(line[0]) ||
                   !char.IsLetterOrDigit(line[^1])||InvalidSentence.IsMatch(line) ||
                   line.Count(c=>c==' ') is <6 or >32 || line.Count(char.IsLetter)<line.Length*.6 ||
                   SensitiveText.Detected(line))continue;
                if(!sentence.EndsWith('.') || !text.Contains(line+'.',StringComparison.Ordinal))continue;
                if(line.Count(c=>c=='(')!=line.Count(c=>c==')')||line.Count(c=>c=='[')!=line.Count(c=>c==']'))continue;
                var (move,strength)=Move(line,section);
                var hits=terms.Count(t=>line.Contains(t,StringComparison.OrdinalIgnoreCase));
                int score=hits*11+titleHits*4+strength+(page==1 && section is "abstract" or "intro"?6:0)+(line.Length<=170?2:0);
                if(line.StartsWith("We "))score+=2;
                pool.Add(new Example(article.Key,article.Title,article.Venue,article.Authors,line+".",page,localId,move,score,article.Url,article.Pdf));
            }
            if(last.Success || pool.Count>600)break;
        }
        return pool.OrderByDescending(x=>x.Score).DistinctBy(x=>x.Excerpt).Take(8).ToList();
    }


    static string Strip(string? text)=>Space.Replace(text??""," ").Trim().Normalize(NormalizationForm.FormKC);
    internal static Article[] Parse(string edition,byte[] data)
    {
        if(!VolumeId.IsMatch(edition))throw new ArgumentException("请选择支持的会议年份。");
        using var input=new MemoryStream(data);
        using var reader=XmlReader.Create(input,new XmlReaderSettings{
            DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=24_000_000,IgnoreComments=true});
        var root=XDocument.Load(reader).Root;
        if(root?.Name!="collection" || root.Attribute("id")?.Value!=edition)
            throw new InvalidDataException("官方目录与所选会议不一致。");
        var venue=edition[5..];
        List<Article> output=[];
        foreach(var volume in root.Elements("volume")) {
            var name=volume.Attribute("id")?.Value;
            if(!Tracks.Contains(venue+"-"+name) ||
                volume.Element("meta")?.Element("venue")?.Value.ToLowerInvariant()!=venue)continue;
            foreach(var p in volume.Elements("paper")) {
                var id=edition+"-"+name+"."+p.Attribute("id")?.Value;
                if(!PaperId.IsMatch(id) || p.Element("pdf")==null || p.Element("withdrawn")!=null ||
                   p.Attribute("type")?.Value is "frontmatter" or "withdrawn" or "retracted")continue;
                string title=Strip(p.Element("title")?.Value),summary=Strip(p.Element("abstract")?.Value);
                if(title.Length is <3 or >480 || summary.Length is <32 or >10000 ||
                   Regex.IsMatch(title,@"\b(RETRACTED|WITHDRAWN|ERRATUM)\b",RegexOptions.IgnoreCase))continue;
                var people=p.Elements("author").Take(21).Select(a=>Strip(a.Element("first")?.Value+" "+a.Element("last")?.Value)).Where(s=>s.Length>0);
                var authors=string.Join(", ",people);
                var tag=venue=="emnlp"?"EMNLP":venue.ToUpperInvariant();
                output.Add(new Article(id,title,tag+" "+edition[..4],authors,summary));
            }
        }
        if(output.Count==0)throw new InvalidDataException("这一年的主会目录暂不可用，请换一个年份。");
        return output.ToArray();
    }

    async Task<byte[]> Download(string url,int limit,CancellationToken ct)
    {
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        using HttpRequestMessage request=new(HttpMethod.Get,url);
        request.Headers.UserAgent.ParseAdd("PaperLume/0.4 (local scholarly reference reader)");
        try{
            using var res=await (client??Http).SendAsync(request,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            if(!res.IsSuccessStatusCode)
                throw new InvalidOperationException($"暂时无法获取该会议的公开资料（HTTP {(int)res.StatusCode}）。可切换其他年份或选用本地例句。");
            if(res.Content.Headers.ContentLength>limit)throw new InvalidDataException("文件太大，请直接查看原文。");
            using MemoryStream content=new();
            using var stream=await res.Content.ReadAsStreamAsync(timeout.Token);
            var chunk=new byte[65536];
            int n;
            while((n=await stream.ReadAsync(chunk,timeout.Token))>0){
                if(content.Length+n>limit)throw new InvalidDataException("文件太大，请直接查看原文。");
                content.Write(chunk,0,n);
            }
            return content.ToArray();
        }catch(OperationCanceledException) when(!ct.IsCancellationRequested){throw new TimeoutException("等待官方资料超时，本地书库仍可使用。");}
        catch(HttpRequestException){throw new InvalidOperationException("无法访问公开会议资料，请检查网络或改用本地例句。");}
    }

    async Task<Article[]> Get(string edition,CancellationToken ct)
    {
        var catalog=CatalogUrl(edition);
        if(catalog==null&&!VolumeId.IsMatch(edition))throw new ArgumentException("请选择支持的会议和年份。");
        int limit=catalog!=null?16_000_000:24_000_000;
        Article[] ParseVolume(byte[] data)=>catalog!=null?ParseMl(edition,data):Parse(edition,data);
        if(volumes.TryGetValue(edition,out var existing))return existing;
        await fetch.WaitAsync(ct);
        try {
            if(volumes.TryGetValue(edition,out existing))return existing;
            var parent=Directory.CreateDirectory(Path.Combine(dataRoot,"proceedings")).FullName;
            var path=Path.Combine(parent,edition+(catalog!=null?".html":".xml"));
            if(File.Exists(path) && new FileInfo(path).Length<=limit) {
                try{return Store(edition,ParseVolume(await File.ReadAllBytesAsync(path,ct)));}
                catch(Exception e)when(e is InvalidDataException or XmlException){}
            }
            var bytes=await Download(catalog??"https://raw.githubusercontent.com/acl-org/acl-anthology/master/data/xml/"+edition+".xml",limit,ct);
            var articles=ParseVolume(bytes);
            var temp=path+".part";
            await File.WriteAllBytesAsync(temp,bytes,ct);
            File.Move(temp,path,true);
            return Store(edition,articles);
        }catch(XmlException){throw new InvalidDataException("无法解析官方会议目录。");}
        finally{fetch.Release();}
    }

    Article[] Store(string edition,Article[] articles)
    {
        // The newest few volumes are hot. Older indexes stay on disk.
        if(volumes.Count>=3)volumes.TryRemove(volumes.Keys.First(),out _);
        return volumes[edition]=articles;
    }

    internal async Task<object> Search(string edition,string query,string section,CancellationToken ct)
    {
        var terms=Terms(query);
        if(terms.Length==0)throw new ArgumentException("请填写英文检索词，或试试“检索”“推理”“问答”等关键词。");
        var rows=await Get(edition,ct);
        var hits=rows.Select(a=>new {article=a,score=terms.Sum(v=>
            (a.Title.Contains(v,StringComparison.OrdinalIgnoreCase)?6:0)+(a.Abstract.Contains(v,StringComparison.OrdinalIgnoreCase)?1:0))})
            .Where(h=>h.score>0).OrderByDescending(h=>h.score).ToArray();
        if(CatalogUrl(edition)!=null){
            var titles=hits.Take(20).Select(h=>h.article).ToArray();
            return new {terms,indexed=rows.Length,matched=hits.Length,titles,examples=Array.Empty<Example>()};
        }
        var found=new List<Example>();
        foreach(var hit in hits.Take(45)){
            var sample=Pick(hit.article,[(1,hit.article.Abstract)],section,terms,"",ct).FirstOrDefault();
            if(sample!=null)found.Add(sample);
            if(found.Count>=15)break;
        }
        return new {terms,indexed=rows.Length,matched=hits.Length,examples=found};
    }

    internal async Task<List<Example>> Paper(string key,string query,string section,CancellationToken ct)
    {
        var match=MlKey.Match(key);
        string edition;
        if(PaperId.IsMatch(key))edition=key[..key.IndexOf('-')];
        else if(match.Success&&CatalogUrl(match.Groups["edition"].Value)!=null)edition=match.Groups["edition"].Value;
        else throw new ArgumentException("请选择主会论文。");
        var terms=Terms(query);
        var articles=await Get(edition,ct);
        var article=articles.FirstOrDefault(x=>x.Key==key)??throw new InvalidOperationException("未找到该主会论文。");
        var pages=await ReadPages(article,ct);
        return Pick(article,pages,section,terms,"",ct);
    }

    // Keep only the text of a few verified documents in process. Never persist
    // the downloaded PDFs or the user's keywords to disk.
    readonly LinkedList<(string key,string title,List<(int,string)> pages,int count)> recent=new();
    int characters;
    async Task<List<(int,string)>> ReadPages(Article article,CancellationToken ct)
    {
        lock(recent){
            for(var item=recent.First;item!=null;item=item.Next){
                if(item.Value.key!=article.Key||item.Value.title!=article.Title)continue;
                recent.Remove(item);
                recent.AddFirst(item);
                return item.Value.pages;
            }
        }
        var url=article.Pdf??"https://aclanthology.org/"+article.Key+".pdf";
        var bytes=await Download(url,24_000_000,ct);
        if(!bytes.AsSpan().StartsWith("%PDF-"u8))throw new InvalidDataException("未收到正式版 PDF。");
        var pages=LibraryStore.ExtractProceedingsPages(bytes,ct);
        if(pages.Count==0||!Matches(article.Title,pages[0].Item2))throw new InvalidDataException("PDF 首页题名无法核对，请直接查看原文。");
        ct.ThrowIfCancellationRequested();
        lock(recent){
            int count=pages.Sum(p=>p.Item2.Length);
            recent.AddFirst((article.Key,article.Title,pages,count));
            characters+=count;
            while(recent.Count>5||characters>1_600_000){
                characters-=recent.Last!.Value.count;
                recent.RemoveLast();
            }
        }
        return pages;
    }
}
