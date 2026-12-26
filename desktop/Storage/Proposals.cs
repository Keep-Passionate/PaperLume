using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    private sealed record WritingSource(string Paper,int Page,string Link,string Why);
    private sealed record Wording(string Label,string Text,string Chinese,string Strength,string Limit,WritingSource[] Sources);

    // Keep long explanations off the overview path. Variants are immutable and
    // loaded only when the user or a scoped client opens the individual record.
    static DeskItem WithOptions(Session s,DeskItem item)
    {
        if(item.Kind=="evidence")return item with{Grounding=SourceOf(s,item)};
        if(item.Kind!="proposal")return item;
        var result=s.List("SELECT choices,chosen FROM lab_rewrites WHERE record=@0",
            r=>(options:r.GetString(0),chosen:r.GetInt32(1)),item.Id).SingleOrDefault();
        if(result.options==null)return item;
        return item with{
            Variants=JsonSerializer.Deserialize<Wording[]>(result.options,DeskJson)
                    ??throw new InvalidDataException("写法记录不完整，请核对原稿。"),
            Chosen=result.chosen
        };
    }
    static void SaveOptions(Session s,string id,JsonElement a,string project,string kind,string quote)
    {
        if(!a.TryGetProperty("variants",out var choices))return;
        if(kind!="proposal"||choices.ValueKind!=JsonValueKind.Array||choices.GetArrayLength() is <2 or >4)
            throw new ArgumentException("仅修改建议可同时提供 2 至 4 种写法。");
        List<Wording> options=[];
        foreach(var value in choices.EnumerateArray()){
            string label=Need(value,"label",44);
            string text=Str(value,"text",24000,false);
            if(string.IsNullOrWhiteSpace(text)||text.Trim()==quote.Trim()||
               options.Any(v=>v.Label==label||v.Text.Trim()==text.Trim()))
                throw new ArgumentException("请给出有区别的标题和替代写法。");
            List<WritingSource> sources=[];
            if(value.TryGetProperty("sources",out var links)){
                if(links.ValueKind!=JsonValueKind.Array||links.GetArrayLength()>4)
                    throw new ArgumentException("每种写法最多关联四个出处。");
                foreach(var link in links.EnumerateArray()){
                    var paper=Str(link,"paper",32);
                    var url=PublicLink(link);
                    int page=Int(link,"page",0);
                    if(paper!=""){
                        RequirePaper(s,project,ValidId(paper));
                        var doc=Get(s,paper);
                        if(page>0&&(page>doc.pages||!doc.hasPdf))throw new ArgumentException("请核对参考论文的 PDF 页码。");
                    }else if(url==""||page!=0)throw new ArgumentException("请关联项目内的论文或原文链接，页码需对应本机 PDF。");
                    sources.Add(new(paper,page,url,Need(link,"why",650)));
                }
            }
            options.Add(new(label,text,Need(value,"chinese",8000),Need(value,"strength",2000),
                Need(value,"limit",2000),sources.ToArray()));
        }
        s.Run("INSERT INTO lab_rewrites(record,choices) VALUES(@0,@1)",id,JsonText(options));
    }

    static object TargetContext(Session s,string project,string id)
    {
        var item=Record(s,project,id);
        if(item.Kind!="proposal"||item.State!="open")throw new ArgumentException("请选择一条待处理的改稿建议。");
        var (revision,d,_)=Manuscript(s,project,item.Draft);
        var section=FindSection(d,item.Section);
        var text=section["text"]?.ToString()??"";
        var quote=item.Quote;
        int from=text.IndexOf(quote,StringComparison.Ordinal);
        bool match=from>=0&&quote!=""&&from==text.LastIndexOf(quote,StringComparison.Ordinal);
        string problem=match?"":from<0?"原文已变化，不能直接替换。":"该段原文出现多次，不能确定替换位置。";
        int end=from+quote.Length;
        int line=match?1+text.AsSpan(0,from).Count('\n'):0;
        return new{revision,heading=section["name"]?.ToString()??"",match,line,problem,
            before=match?text[Math.Max(0,from-120)..from]:"",
            after=match?text[end..Math.Min(text.Length,end+120)]:""};
    }
}
