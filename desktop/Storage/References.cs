using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;
public sealed partial class LibraryStore
{
    // Suggestions are kept separate from user-confirmed citations. Work only on demand,
    // on one paper and its potential citing papers. Never use the publication date as proof.
    public object Discover(string paperId, CancellationToken ct)
    {
        ValidId(paperId);
        return Read(sql=>{
            var titles=sql.List("SELECT id,title FROM papers WHERE deletedAt=''",r=>(id:r.GetString(0),title:Compact(r.GetString(1))))
                .Where(row=>row.title.Length>=(row.title.Any(ch=>ch>0x2e80)?12:26)).ToList();
            var target=titles.Find(p=>p.id==paperId);
            var ids=sql.List("SELECT id FROM papers WHERE deletedAt='' AND fingerprint IS NOT NULL",r=>r.GetString(0));
            List<object> found=[];
            foreach(var id in ids){
                ct.ThrowIfCancellationRequested();
                var compare=id==paperId?titles.Where(t=>t.id!=id).ToList():titles.Where(t=>t.id==paperId).ToList();
                if(compare.Count==0)continue;
                var pages=sql.List("SELECT page,text FROM body WHERE paperId=@0 ORDER BY page",r=>(page:r.GetInt32(0),text:r.GetString(1)),id);
                bool references=false;
                foreach(var (page,text) in pages){
                    ct.ThrowIfCancellationRequested();
                    if(compare.Count==0)break;
                    string section=text;
                    if(!references){
                        var heading=Regex.Match(text,@"(?i)(?:^|\s)(?:references|bibliography|literature cited|参考文献)[\s:：.·\[\d]",RegexOptions.CultureInvariant);
                        if(!heading.Success)continue;
                        references=true;
                        section=text[heading.Index..];
                    }
                    var value=Compact(section);
                    for(int i=compare.Count-1;i>=0;i--){
                        var other=compare[i];
                        if(!value.Contains(other.title,StringComparison.Ordinal))continue;
                        found.Add(new {from=id,to=other.id,page,kind="cite",origin="candidate",basis="参考文献标题后匹配到完整题名，待核对原页。"});
                        compare.RemoveAt(i);
                        if(found.Count>=300)return found;
                    }
                }
            }
            return found;
        });
    }
    static string Compact(string text) => new(text.Normalize(NormalizationForm.FormKC).Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
}
