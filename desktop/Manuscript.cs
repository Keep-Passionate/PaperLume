using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace PaperLume;

// Narrow DTO by design: research notes, history, prompts, local file locations
// and private evidence do not enter manuscript exports.
internal static class Manuscript
{
    internal sealed record Section(string Name,string Text);
    internal sealed record Reference(string Title,string Authors,string Venue,string Url);
    internal sealed record Paper(string Title,Section[] Sections,Reference[] References,string? Byline=null);
    static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    static readonly UTF8Encoding Utf8=new(false,true);
    static readonly HashSet<string> Publishers=["aclanthology.org","proceedings.neurips.cc","proceedings.mlr.press","openaccess.thecvf.com",
        "doi.org","arxiv.org","openreview.net","dl.acm.org","ieeexplore.ieee.org","neurips.cc","ojs.aaai.org","www.usenix.org","acm.org"];

    internal static byte[] Format(JsonElement source,string format)
    {
        var p=source.Deserialize<Paper>(Json)??throw new ArgumentException("请先打开一篇稿件。");
        if(p.Sections==null||p.References==null||p.Sections.Length==0||p.Sections.Any(s=>string.IsNullOrWhiteSpace(s.Text)))
            throw new ArgumentException("请先添加正文。");
        if(SensitiveText.Detected(JsonSerializer.Serialize(p)))throw new ArgumentException("请移除疑似凭据后再导出。");
        foreach(var r in p.References)
            if(r.Url!=""&&(!Uri.TryCreate(r.Url,UriKind.Absolute,out var u)||u.Scheme!="https"||u.UserInfo.Length>0||
               !Publishers.Contains(u.Host)||!u.IsDefaultPort||!Regex.IsMatch(r.Url,@"^https://[a-z0-9.-]+/[A-Za-z0-9./_():?=+&~-]+\z")))
                throw new ArgumentException("参考链接需来自官方论文页面。");
        return format switch{
            "docx"=>Word(p),
            "md"=>Utf8.GetBytes(Plain(p,false)),
            "tex"=>Utf8.GetBytes(Plain(p,true)),
            _=>throw new ArgumentException("稿件格式不支持。")};
    }
    static string Escape(string value)=>Regex.Replace(value,@"[\\#%_$&{}~^]",m=>m.Value switch{
        "\\"=>@"\textbackslash{}","~"=>@"\textasciitilde{}","^"=>@"\textasciicircum{}",_=>"\\"+m.Value});

    static string Plain(Paper p,bool tex)
    {
        var s=new StringBuilder();
        if(tex){
            s.AppendLine(@"\documentclass[12pt]{article}")
             .AppendLine(@"\usepackage{xeCJK}")
             .AppendLine(@"\IfFontExistsTF{SimSun}{\setCJKmainfont{SimSun}[AutoFakeBold=2]}{\setCJKmainfont{FandolSong-Regular.otf}[AutoFakeBold=2]}")
             .AppendLine(@"\IfFontExistsTF{Times New Roman}{\setmainfont{Times New Roman}}{}")
             .AppendLine(@"\setlength{\textwidth}{6.5in}\setlength{\oddsidemargin}{0in}")
             .AppendLine(@"\setlength{\parindent}{0pt}\setlength{\parskip}{6pt}")
             .AppendLine(@"\usepackage[hidelinks]{hyperref}")
             .AppendLine(@"\setlength{\textheight}{8.9in}\setlength{\topmargin}{-0.45in}")
             .AppendLine(@"\begin{document}")
             .AppendLine(@"\begin{center}\LARGE\bfseries "+Escape(p.Title)+@"\end{center}");
        }else {
            s.AppendLine("# "+p.Title);
            if(!string.IsNullOrWhiteSpace(p.Byline))s.AppendLine().AppendLine(p.Byline);
        }
        void Heading(string heading)=>s.AppendLine().AppendLine(tex?@"\section*{"+Escape(heading)+"}":"## "+heading).AppendLine();
        foreach(var section in p.Sections){
            Heading(section.Name);
            if(tex)foreach(var line in section.Text.ReplaceLineEndings("\n").Split('\n',StringSplitOptions.RemoveEmptyEntries))
                s.AppendLine(Escape(line)).AppendLine();
            else s.AppendLine(section.Text.Trim());
        }
        if(p.References.Length>0){
            Heading("参考文献");
            for(int i=0;i<p.References.Length;i++){
                var item=p.References[i];
                var who=Authors(item);
                var title=item.Title.TrimEnd('.')+".";
                var venue=string.IsNullOrWhiteSpace(item.Venue)?"":" "+item.Venue.TrimEnd('.')+".";
                if(tex&&string.IsNullOrEmpty(item.Url))
                    s.Append(@"\noindent [").Append(i+1).Append("] ").Append(Escape(who+title+venue)).AppendLine(@"\par");
                else if(tex)s.Append(@"\noindent [").Append(i+1).Append("] ").Append(Escape(who))
                    .Append(@"\href{").Append(item.Url).Append("}{").Append(Escape(item.Title))
                    .Append("}. ").Append(Escape(item.Venue)).AppendLine(@".\par");
                else s.AppendLine($"[{i+1}] {who}{title}{venue}"+(item.Url==""?"":" <"+item.Url+">")).AppendLine();
            }
        }
        if(tex)s.AppendLine(@"\end{document}");
        return s.ToString();
    }

    static string Authors(Reference r)=>string.IsNullOrWhiteSpace(r.Authors)?"":r.Authors.TrimEnd('.')+". ";
    static readonly XNamespace W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    static readonly XNamespace R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    static readonly XNamespace Rel="http://schemas.openxmlformats.org/package/2006/relationships";
    static readonly XNamespace Types="http://schemas.openxmlformats.org/package/2006/content-types";
    static XElement Val(string element,string value)=>new(W+element,new XAttribute(W+"val",value));
    static XElement Style(string id,string name,string size,bool heading=false,bool first=false)
    {
        var par=new XElement(W+"pPr",heading?new XElement(W+"keepNext"):null,
            new XElement(W+"widowControl"),new XElement(W+"spacing",new XAttribute(W+"before",heading&&!first?260:0),
                new XAttribute(W+"after",120),new XAttribute(W+"line",264),new XAttribute(W+"lineRule","auto")),
            heading&&!first?Val("outlineLvl","0"):null);
        return new XElement(W+"style",new XAttribute(W+"type","paragraph"),new XAttribute(W+"styleId",id),
            id=="Normal"?new XAttribute(W+"default","1"):null,Val("name",name),
            id!="Normal"?Val("basedOn","Normal"):null,Val("next","Normal"),new XElement(W+"qFormat"),par,
            new XElement(W+"rPr",new XElement(W+"rFonts",new XAttribute(W+"ascii","Times New Roman"),
            new XAttribute(W+"hAnsi","Times New Roman"),new XAttribute(W+"eastAsia",heading?"微软雅黑":"宋体")),
            heading?new XElement(W+"b"):null,Val("color","000000"),Val("sz",size),Val("szCs",size)));
    }
    static XElement Link(string type,string id,string target,bool external=false)=>
        new(Rel+"Relationship",new XAttribute("Id",id),new XAttribute("Type",R.NamespaceName+"/"+type),
            new XAttribute("Target",target),external?new XAttribute("TargetMode","External"):null);
    static XElement Run(string text,bool link=false)=>new(W+"r",
        link?new XElement(W+"rPr",Val("color","284876"),Val("u","single")):null,
        new XElement(W+"t",new XAttribute(XNamespace.Xml+"space","preserve"),text));
    static XElement P(string style,params object[] runs)=>new(W+"p",new XElement(W+"pPr",Val("pStyle",style)),runs);
    static byte[] Word(Paper paper)
    {
        var rels=new XElement(Rel+"Relationships",Link("styles","rId1","styles.xml"));
        var body=new XElement(W+"body",P("Title",Run(paper.Title)));
        if(!string.IsNullOrWhiteSpace(paper.Byline))body.Add(P("Normal",Run(paper.Byline)));
        foreach(var section in paper.Sections){
            body.Add(P("Heading1",Run(section.Name)));
            foreach(var line in section.Text.ReplaceLineEndings("\n").Split('\n',StringSplitOptions.RemoveEmptyEntries))
                body.Add(P("Normal",Run(line)));
        }
        if(paper.References.Length>0)body.Add(P("Heading1",Run("参考文献")));
        for(int i=0;i<paper.References.Length;i++){
            var item=paper.References[i];
            var id="rId"+(i+2);
            string tail=(item.Title.EndsWith('.')?"":".")+(string.IsNullOrWhiteSpace(item.Venue)?"":" "+item.Venue.TrimEnd('.')+".");
            if(string.IsNullOrEmpty(item.Url)){
                body.Add(P("Normal",Run($"[{i+1}] "+Authors(item)+item.Title+tail)));
                continue;
            }
            rels.Add(Link("hyperlink",id,item.Url,true));
            body.Add(P("Normal",Run($"[{i+1}] "+Authors(item)),
                new XElement(W+"hyperlink",new XAttribute(R+"id",id),Run(item.Title,true)),Run(tail)));
        }
        body.Add(new XElement(W+"sectPr",new XElement(W+"pgSz",new XAttribute(W+"w",12240),new XAttribute(W+"h",15840)),
            new XElement(W+"pgMar",new[]{"top","right","bottom","left"}.Select(x=>new XAttribute(W+x,1440)),
                new XAttribute(W+"header",720),new XAttribute(W+"footer",720),new XAttribute(W+"gutter",0))));
        using MemoryStream data=new();
        using(var zip=new ZipArchive(data,ZipArchiveMode.Create,true)){
            void Add(string path,XElement root){
                using var entry=zip.CreateEntry(path,CompressionLevel.Fastest).Open();
                root.Save(entry,SaveOptions.DisableFormatting);
            }
            Add("[Content_Types].xml",new XElement(Types+"Types",
                new XElement(Types+"Default",new XAttribute("Extension","rels"),new XAttribute("ContentType","application/vnd.openxmlformats-package.relationships+xml")),
                new XElement(Types+"Default",new XAttribute("Extension","xml"),new XAttribute("ContentType","application/xml")),
                new XElement(Types+"Override",new XAttribute("PartName","/word/document.xml"),new XAttribute("ContentType","application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml")),
                new XElement(Types+"Override",new XAttribute("PartName","/word/styles.xml"),new XAttribute("ContentType","application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"))));
            Add("_rels/.rels",new XElement(Rel+"Relationships",Link("officeDocument","rId1","word/document.xml")));
            Add("word/document.xml",new XElement(W+"document",new XAttribute(XNamespace.Xmlns+"w",W),new XAttribute(XNamespace.Xmlns+"r",R),body));
            Add("word/styles.xml",new XElement(W+"styles",new XAttribute(XNamespace.Xmlns+"w",W),
                Style("Normal","Normal","24"),Style("Title","Title","36",true,true),Style("Heading1","heading 1","30",true)));
            Add("word/_rels/document.xml.rels",rels);
        }
        return data.ToArray();
    }
}
