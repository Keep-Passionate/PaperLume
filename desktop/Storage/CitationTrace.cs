using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PaperLume;

public sealed partial class LibraryStore
{
    static readonly Regex BibliographyHeading=new(
        @"(?:^|\s)(?:References|REFERENCES|Bibliography|BIBLIOGRAPHY|Literature Cited|LITERATURE CITED|参考文献)(?=[\s:：.·\[\d]|$)",
        RegexOptions.CultureInvariant);

    // PDF fonts often erase spaces or split words at hard line breaks. Derive
    // a title key, but return the corresponding characters from the page.
    internal static string? TitleOnPage(string text,string title)
    {
        var key=Compact(title);
        if(key.Length<(key.Any(x=>x>0x2e80)?8:20)||key.Length>520)return null;
        string normalized=text.Normalize(NormalizationForm.FormKC);
        var value=new StringBuilder(normalized.Length);
        var positions=new List<int>(normalized.Length);
        for(int i=0;i<normalized.Length;i++){
            char ch=normalized[i];
            if(!char.IsLetterOrDigit(ch))continue;
            value.Append(char.ToLowerInvariant(ch));positions.Add(i);
        }
        int at=value.ToString().IndexOf(key,StringComparison.Ordinal);
        if(at<0)return null;
        int start=positions[at],end=positions[at+key.Length-1]+1;
        return end-start<=520?normalized[start..end]:null;
    }

    static object TraceCitation(Session s,JsonElement args,string project)
    {
        var from=Id(args,"from");
        var to=Id(args,"to");
        if(from==to)throw new ArgumentException("请选择两篇不同的论文。");
        if(project!=""){RequirePaper(s,project,from);RequirePaper(s,project,to);}
        var source=Get(s,from);
        var target=Get(s,to);
        if(source.deletedAt!=""||target.deletedAt!="")throw new ArgumentException("论文已移到回收站。");
        if(!source.hasPdf)throw new InvalidOperationException("请先为引用方添加全文。");
        object spot(int page,string text,string match)=>new{page,text,match,projectLink=project!=""?
            PaperLocation(project,from,page):$"paperlume://paper/{from}?page={page}"};
        var edge=CatalogArray(s,"graph.edges").OfType<JsonObject>().FirstOrDefault(e=>
            e["kind"]?.ToString()=="cite"&&e["from"]?.ToString()==from&&e["to"]?.ToString()==to);
        object? mention=null,reference=null;
        int heading=0;
        if(int.TryParse(edge?["page"]?.ToString(),out var claimed)&&claimed>0&&edge?["quote"]?.ToString() is {Length:>0} quote){
            var line=s.Text("SELECT text FROM body WHERE paperId=@0 AND page=@1",from,claimed)??"";
            if(QuotedLine(line,quote) is {} found)mention=spot(claimed,found,"excerpt");
        }
        // Bound temporary memory even for a book. This operation is only run
        // for one explicitly requested pair. It never saves a new relationship.
        int checkedPages=0,after=0;
        while(reference==null&&checkedPages<500){
            var rows=s.List("SELECT page,text FROM body WHERE paperId=@0 AND page>@1 ORDER BY page LIMIT 20",
                r=>(page:r.GetInt32(0),text:r.GetString(1)),from,after);
            foreach(var (page,raw) in rows){
                checkedPages++;after=page;
                var text=raw;
                if(heading==0){
                    var head=BibliographyHeading.Match(text);
                    if(!head.Success)continue;
                    heading=page;
                    text=text[(head.Index+head.Length)..];
                }
                var title=TitleOnPage(text,target.title);
                if(title!=null){reference=spot(page,title,"title");break;}
                if(target.doi.Length>=10){
                    var pos=text.IndexOf(target.doi,StringComparison.OrdinalIgnoreCase);
                    if(pos>=0&&(pos+target.doi.Length==text.Length||!char.IsLetterOrDigit(text[pos+target.doi.Length]))){
                        reference=spot(page,text.Substring(pos,target.doi.Length),"doi");break;
                    }
                }
            }
            if(rows.Count<20)break;
        }
        var state=reference!=null?"located":checkedPages==0?"notIndexed":checkedPages>=500&&source.pages>after?
            "partial":heading==0?"noHeading":"notLocated";
        return new{project,from,to,state,heading,checkedPages,mention,reference};
    }
}
