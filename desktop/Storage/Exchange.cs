using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

internal record ExchangePaper(string Id,string Title,string Authors,string Year,string Venue,
    string Doi,string Arxiv,string Summary,string[] Groups,bool Pdf=false,int Version=0,bool Trashed=false)
{
    static string Normalize(string s)=>Regex.Replace(s.Normalize(NormalizationForm.FormKC).Trim().TrimEnd('.').ToLowerInvariant(),@"\s+"," ");
    static string CleanDoi(string s)=>Regex.Replace(Normalize(s),@"^(?:doi:\s*|https?://(?:dx\.)?doi.org/)","");
    static string Ax(string s)=>Regex.Replace(Normalize(s),@"v\d+$","");
    static bool Conflict(string first,string second)=>first!=""&&second!=""&&first!=second;
    static bool Same(string first,string second)=>first.Length>0&&first==second;
    internal string Identifier=>CleanDoi(Doi);
    internal string Preprint=>Ax(Arxiv.Length==0?Regex.Match(Identifier,@"(?<=10\.48550/arxiv\.)\d{4}\.\d{4,5}(?:v\d+)?").Value:Arxiv);
    // Unify typographic forms, retaining mathematical punctuation and word order.
    internal string TitleKey=>Regex.Replace(Normalize(Title),@"[\p{Pd}\u2212]","-")
        .Replace('’','\'').Replace('‘','\'').Replace('“','"').Replace('”','"')
        .Replace("\u00ad","").Replace("\u200b","");

    internal sealed record MatchResult(string Status,ExchangePaper? Paper);
    internal sealed class Index
    {
        readonly Dictionary<string,List<ExchangePaper>> map=new(StringComparer.Ordinal);
        static IEnumerable<string> Keys(ExchangePaper p)
        {
            if(p.Identifier.Length>0)yield return "d:"+p.Identifier;
            if(p.Preprint.Length>0)yield return "a:"+p.Preprint;
            if(p.TitleKey.Length>0)yield return "t:"+p.TitleKey;
        }
        internal Index(IEnumerable<ExchangePaper> items){foreach(var item in items)Add(item);}
        internal void Add(ExchangePaper paper)
        {
            foreach(var key in Keys(paper)){
                if(!map.TryGetValue(key,out var list))map[key]=list=[];
                list.Add(paper);
            }
        }
        internal MatchResult Find(ExchangePaper candidate)
        {
            var matches=Keys(candidate).SelectMany(k=>map.GetValueOrDefault(k)??[]).DistinctBy(p=>p.Id).Take(2).ToList();
            if(matches.Count==0)return new("new",null);
            if(matches.Count>1)return new("conflict",null);
            var match=matches[0];
            var doi=Same(candidate.Identifier,match.Identifier);
            var arxiv=Same(candidate.Preprint,match.Preprint);
            if(match.Trashed||Conflict(candidate.Preprint,match.Preprint)||
                (Conflict(candidate.Identifier,match.Identifier)&&(!arxiv||
                 !new[]{candidate.Identifier,match.Identifier}.Any(x=>x.StartsWith("10.48550/arxiv."))))||
                (!doi&&!arxiv&&(candidate.TitleKey.Length<12 || Conflict(candidate.Year,match.Year))))
                return new("conflict",match);
            return new(doi?"doi":arxiv?"arxiv":"title",match);
        }
    }
}

public sealed partial class LibraryStore
{
    internal ExchangePaper[] ExchangePapers()=>Read(s=>s.List(PapersSql,Content).Select(p=>new ExchangePaper(
        p.id,p.title,p.authors,p.year,p.venue,p.doi,p.arxiv,p.@abstract,p.collections,p.hasPdf,0,p.deletedAt!="")).ToArray());

    internal ImportResult ImportExchange(ExchangePaper p,string[] groups)
    {
        return Write(s=>{
            var index=new ExchangePaper.Index(s.List(PapersSql,Content).Select(v=>new ExchangePaper(v.id,v.title,v.authors,v.year,v.venue,v.doi,v.arxiv,"",[],v.hasPdf,0,v.deletedAt!="")));
            var result=index.Find(p);
            if(result.Status=="conflict")throw new InvalidOperationException("本机存在同名、已删除或标识冲突的条目，请先核对。");
            if(result.Paper!=null){
                // A formatted author list can differ across the two products.
                // Keep the original record and all of its existing memberships.
                AddToCollections(s,result.Paper.Id,groups);
                return new ImportResult(result.Paper.Id,result.Paper.Title,true);
            }
            return AddEntry(s,JsonSerializer.SerializeToElement(new {title=p.Title,authors=p.Authors,year=p.Year,
                venue=p.Venue,doi=p.Doi,arxiv=p.Arxiv,@abstract=p.Summary,collections=groups}));
        });
    }
}
