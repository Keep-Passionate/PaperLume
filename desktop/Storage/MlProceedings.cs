using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace PaperLume;

internal sealed partial class Conference
{
    // An ML catalogue contains titles, not quotable passages. Keep the item
    // separate from Example until the selected paper passes PDF verification.
    static readonly Dictionary<string,int> IcmlVolumes=new(){
        ["2022.icml"]=162,["2023.icml"]=202,["2024.icml"]=235,["2025.icml"]=267,["2026.icml"]=306
    };
    static readonly Dictionary<string,int> NeuripsVolumes=new(){
        ["2022.neurips"]=35,["2023.neurips"]=36,["2024.neurips"]=37,["2025.neurips"]=38
    };
    static readonly Regex MlKey=new(@"^(?<edition>202[2-6]\.(?:icml|neurips)):(?<id>[a-z0-9-]{1,88})\z");
    static readonly Regex Slug=new(@"^[a-z0-9][a-z0-9-]{0,87}\z");
    static readonly Regex NeuripsHash=new(@"^[a-f0-9]{32}\z");
    static readonly Regex ExcludedTitle=new(@"^(?:Position(?:\s+Paper)?\s*[:：—–-]|Preface\b)|\b(?:RETRACTED|WITHDRAWN|ERRATUM)\b",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    static readonly Regex Markup=new(@"<[^<>]+>",RegexOptions.NonBacktracking);
    static string? CatalogUrl(string edition)
    {
        if(IcmlVolumes.TryGetValue(edition,out int volume))return $"https://proceedings.mlr.press/v{volume}/";
        if(!NeuripsVolumes.ContainsKey(edition))return null;
        string suffix=edition=="2025.neurips"?"/vol38-main-conference":"";
        return "https://proceedings.neurips.cc/paper_files/paper/"+edition[..4]+suffix;
    }
    static string Between(string s,string before,string after)
    {
        int start=s.IndexOf(before,StringComparison.Ordinal);
        if(start<0)return "";
        start+=before.Length;
        int end=s.IndexOf(after,start,StringComparison.Ordinal);
        return end<0?"":s[start..end];
    }
    static string HtmlText(string value)=>Strip(WebUtility.HtmlDecode(Markup.Replace(value," ")));
    internal static Article[] ParseMl(string edition,byte[] bytes)
    {
        string url=CatalogUrl(edition)??throw new ArgumentException("该会议年份没有可用的正式目录。");
        if(bytes.Length>16_000_000)throw new InvalidDataException("正式目录超过大小限制。");
        string html=Encoding.UTF8.GetString(bytes),year=edition[..4];
        bool icml=IcmlVolumes.TryGetValue(edition,out int volume);
        string header=icml?$"Volume {volume}: International Conference on Machine Learning":
            "Advances in Neural Information Processing Systems "+NeuripsVolumes[edition];
        if(!html.Contains(header,StringComparison.Ordinal)||
          (!icml&&!html.Contains($@"class=""book-meta"">NeurIPS {year}<",StringComparison.Ordinal)))
            throw new InvalidDataException("论文集与所选会议或年份不一致。");

        var rows=new List<Article>();
        var seen=new HashSet<string>();
        string opener=icml?"<div class=\"paper\">":"<li class=\"conference\" data-track=\"conference\">";
        int offset=0;
        while((offset=html.IndexOf(opener,offset,StringComparison.Ordinal))>=0){
            offset+=opener.Length;
            int end=html.IndexOf(icml?"</div>":"</li>",offset,StringComparison.Ordinal);
            if(end<0)break;
            if(end-offset>32000)continue;
            var block=html[offset..end];
            offset=end;
            string title,authors,slug,landing,pdf;
            if(icml){
                title=HtmlText(Between(block,"<p class=\"title\">","</p>"));
                authors=HtmlText(Between(block,"<span class=\"authors\">","</span>"));
                slug=Between(block,"href=\""+url,".html\">abs</a>");
                if(!Slug.IsMatch(slug))continue;
                landing=url+slug+".html";
                string directory=volume<235?url:$"https://raw.githubusercontent.com/mlresearch/v{volume}/main/assets/";
                pdf=directory+slug+"/"+slug+".pdf";
                if(!block.Contains($"href=\"{pdf}\"",StringComparison.Ordinal))continue;
            }else{
                string path=$"/paper_files/paper/{year}/";
                const string suffix="-Abstract-Conference.html";
                slug=Between(block,"href=\""+path+"hash/",suffix+"\">");
                if(!NeuripsHash.IsMatch(slug)||!block.Contains(">Main Conference Track</span>",StringComparison.Ordinal))continue;
                title=HtmlText(Between(block,slug+suffix+"\">","</a>"));
                authors=HtmlText(Between(block,"<span class=\"paper-authors\">","</span>"));
                string basis="https://proceedings.neurips.cc"+path;
                landing=basis+"hash/"+slug+suffix;
                pdf=basis+"file/"+slug+"-Paper-Conference.pdf";
            }
            if(title.Length is <4 or >480||authors.Length is 0 or >4000||ExcludedTitle.IsMatch(title)||!seen.Add(slug))continue;
            rows.Add(new Article(edition+":"+slug,title,(icml?"ICML ":"NeurIPS ")+year,authors,"",landing,pdf));
        }
        if(rows.Count==0)throw new InvalidDataException("没有核对到主会论文。可换一个年份或浏览精选例句。");
        return rows.ToArray();
    }
}
