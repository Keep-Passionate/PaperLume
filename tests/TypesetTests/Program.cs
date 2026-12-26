using PaperLume;
using System.Text;
using System.IO.Compression;
var sample="""
\title{Timing a retrieval request}
\author{匿名工作稿}
\maketitle
\section{Motivation}
一段可以复核的中英混合测试，参见式 \eqref{eq:time} 及参考文献 \cite{example}。
A transfer of $S$ bytes over a link with throughput $B$ requires
\begin{equation}
T = \frac{S}{B}+L. \label{eq:time}
\end{equation}
\begin{center}
\begin{tabular}{lc}
\toprule
Symbol & Unit \\
\midrule
$S$ & bytes \\
$B$ & bytes per second \\
\bottomrule
\end{tabular}
\end{center}
\begin{thebibliography}{1}
\bibitem{example} Example. \url{https://example.org/}.
\end{thebibliography}
""";
int n=0;
void Check(bool ok,string why){if(!ok)throw new Exception(why);n++;}
Check(LocalTex.Validate(sample).line==0,"sample");
Check(LocalTex.Validate("\\begin{align*}x&=1\\\\y&=2\\end{align*}").line==0,"alignment");
Check(LocalTex.Validate("costs 20\\% and \\textbf{中文}").line==0,"text");
foreach(string text in new[]{@"\input{test}",@"\include{test}",@"\write18{}",@"\special{test}",@"\def\a{a}",
    @"\csname foo\endcsname",@"\catcode",@"\usepackage{foo}",@"\begin{filecontents}{name}",@"\end{document}",
    @"\openout", @"\begin{\textbf}",@"\label{test\command}",@"\includegraphics{test}",@"\directlua{}",
    @"\read",@"\newcommand{}",@"\begin ",@"\newwrite",@"\endinput",@"^^00",@"\jobname",@"\endcsname",
    @"\verb|text|", @"\immediate",@"\scantokens",@"\@@input",@"\afterassignment"}){
    Check(LocalTex.Validate("text\n"+text).line==2,"denied macro check");
}
Check(LocalTex.Validate("sk-"+new string('x',30)).line==1,"key");
Check(LocalTex.Validate(new string('x',32001)).line==1,"bound");
Check(LocalTex.MakeDocument(sample).EndsWith(@"\end{document}"+'\n'),"document");
var bib="@misc{example, title={Example}}";
using(var archive=new ZipArchive(new MemoryStream(LocalTex.PackSource("zip",sample,bib)))){
    Check(archive.Entries.Select(e=>e.Name).SequenceEqual(["main.tex","references.bib","README.md"]),"pack contains only sources");
    using var t=new StreamReader(archive.GetEntry("main.tex")!.Open());
    using var b=new StreamReader(archive.GetEntry("references.bib")!.Open());
    Check(t.ReadToEnd()==LocalTex.MakeDocument(sample),"source matches PDF input");
    Check(b.ReadToEnd()==bib,"sidecar");
}
Check(Encoding.UTF8.GetString(LocalTex.PackSource("tex",sample,""))==LocalTex.MakeDocument(sample),"standalone");
foreach(var kind in new[]{"tex","zip"}){
    try{LocalTex.PackSource(kind,@"\input{file}","");throw new Exception("accepted unsafe export");}
    catch(ArgumentException){Check(true,"unsafe export refused");}
}
var picked=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAE0lEQVR4nGNglXOEI4ao/EI4AgA9KgZ5fipyjAAAAABJRU5ErkJggg==");
var unused=Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAE0lEQVR4nGP4m+gMRwxf12+DIwDAMA/ticI3sQAAAABJRU5ErkJggg==");
var dir=Path.GetFullPath(Path.Combine("work","tex-tests",Guid.NewGuid().ToString("N")));
Directory.CreateDirectory(dir);
var name=Figures.Store(dir,picked);
var other=Figures.Store(dir,unused);
Check(name.Length==68&&name!=other&&Figures.Store(dir,picked)==name,"immutable figure IDs");
Check(Figures.All(dir).Count()==2,"managed library");
var image=@"\includegraphics[width=0.85\linewidth]{figures/"+name+"}";
var art="See Fig.~\\ref{fig:plot}.\n\\begin{figure}[ht]\n\\centering\n"+image+"\n\\caption{A local test.}\n\\label{fig:plot}\n\\end{figure}";
foreach(var bad in new[]{image.Replace("0.85","1.8"),image.Replace("0.85","0.00"),image.Replace("figures/","../"),
    image.Replace("figures/","https://example.org/"),image+"extra",image.Replace(".png",".pdf"),"\\textbf{"+image+"}",
    image.Replace(name,".png"),image.Replace("width=","height="),image.Replace(name,@"\input{abc}")})
    Check(LocalTex.Validate(bad).line==1,"literal image grammar");
Check(LocalTex.Validate(art).line==0&&LocalTex.Validate(image.Replace("0.85","1")).line==0,"valid figures");
Check(LocalTex.Validate(string.Concat(Enumerable.Repeat(image+"\n",81))).line==81,"figure count");
using(var pack=new ZipArchive(new MemoryStream(LocalTex.PackSource("zip",art+"\n"+image,"",dir)))){
    Check(pack.Entries.Count==3&&pack.GetEntry("figures/"+other)==null,"only used figures included once");
    using var bytes=new MemoryStream();
    using(var src=pack.GetEntry("figures/"+name)!.Open())src.CopyTo(bytes);
    Check(bytes.ToArray().SequenceEqual(picked),"pack preserves figure");
}
File.WriteAllBytes(Path.Combine(dir,"figures",other),picked);
try{Figures.Read(dir,other);throw new Exception("accepted replaced figure");}
catch(ArgumentException){Check(true,"tampered image refused");}
using var tex=new LocalTex(dir);
var missing=await tex.Compile(art.Replace(name,new string('a',64)+".png"),_=>throw new Exception("invalid image start"),CancellationToken.None);
Check(!missing.Ok&&missing.Line==4&&missing.Passes==0,"missing figure located");
Console.WriteLine("Constrained article tests passed: "+n);
if(!args.Contains("--compile"))return;
var report=await tex.Compile(sample,p=>Console.WriteLine("Compiling pass "+p),CancellationToken.None);
Console.WriteLine($"success {report.Ok} passes {report.Passes} ms {report.Ms} warnings {report.Warnings.Length} error {report.Error} {report.Detail}");
Check(report.Ok&&report.Passes>=2&&report.Warnings.Length==0,"cross references");
Console.WriteLine("Line boxes "+report.Spots?.Length+" body lines "+string.Join(',',report.Spots?.Select(s=>s.Line).Distinct()??[]));
Check(report.Spots?.Any(s=>s.Line==6&&s.Page==1)==true,"English source line maps to page");
Check(report.Spots?.Any(s=>s.Line==5&&s.Page==1)==true,"Chinese source line maps to page");
Check(report.Spots!.All(s=>s.H>0&&s.W>0&&s.X>=0&&s.Y>=0&&s.X+s.W<=1.001&&s.Y+s.H<=1.001),"bounded page fractions");
var pdf=tex.Bytes(report.Token);
Check(pdf.Length>4000&&pdf.AsSpan(0,5).SequenceEqual("%PDF-"u8),"file");
File.WriteAllBytes(Path.Combine(dir,"proof.pdf"),pdf);
var two=LocalTex.MakeDocument(sample,true);
Check(two.StartsWith(@"\documentclass[10pt,a4paper,twocolumn]{article}")&&!LocalTex.MakeDocument(sample).Contains("twocolumn"),"separate layouts");
Check(Encoding.UTF8.GetString(LocalTex.PackSource("tex",sample,bib,dir,true))==two,"double source matches PDF input");
using(var pack=new ZipArchive(new MemoryStream(LocalTex.PackSource("zip",sample,bib,dir,true)))){
    using var main=new StreamReader(pack.GetEntry("main.tex")!.Open());
    Check(main.ReadToEnd()==two,"double zip matches PDF input");
}
var doubles=await tex.Compile(sample,_=>{},CancellationToken.None,true);
Console.WriteLine($"Double columns {doubles.Ok} passes {doubles.Passes} ms {doubles.Ms} warnings {doubles.Warnings.Length} {doubles.Error} {doubles.Detail}");
Check(doubles.Ok&&!doubles.Cached&&doubles.Token!=report.Token&&doubles.Passes>=2,"double column proof");
File.WriteAllBytes(Path.Combine(dir,"columns.pdf"),tex.Bytes(doubles.Token));
var again=await tex.Compile(sample,p=>throw new Exception("cache miss"),CancellationToken.None);
Check(again.Cached&&again.Token==report.Token,"reuse");
Console.WriteLine("cached ms "+again.Ms+" bytes "+pdf.Length);
var failed=await tex.Compile("First line.\n\nsecond & third",_=>{},CancellationToken.None);
Console.WriteLine($"Deliberate error at line {failed.Line}. {failed.Detail}");
Check(!failed.Ok&&failed.Line==3,"line number");
Check(tex.Bytes(report.Token).Length==pdf.Length,"last successful proof");
var failTwo=await tex.Compile("First line.\n\nsecond & third",_=>{},CancellationToken.None,true);
Check(!failTwo.Ok&&failTwo.Line==3,"two-column line number");
var blocked=await tex.Compile(@"\input{unavailable}",_=>throw new Exception("unsafe"),CancellationToken.None);
Check(!blocked.Ok&&blocked.Passes==0,"preflight");
var fig=await tex.Compile(art,_=>{},CancellationToken.None);
Console.WriteLine($"Figure {fig.Ok} passes {fig.Passes} ms {fig.Ms} warnings {fig.Warnings.Length} {fig.Error} {fig.Detail}");
Check(fig.Ok&&fig.Warnings.Length==0&&fig.Passes>=2,"figure with caption and reference");
Check(!Directory.EnumerateFileSystemEntries(Path.Combine(dir,"private","typeset")).Any(),"staging cleared");
File.WriteAllBytes(Path.Combine(dir,"figure.pdf"),tex.Bytes(fig.Token));
string prose=String.Join("\n\n",Enumerable.Range(1,65).Select(i=>$"Record {i}. We check whether the text moves into the second column and remains linked to its original source. A separate line for every paragraph."));
var flow=await tex.Compile(prose+"\n\n\\mbox{"+new string('W',75)+"}\n\n",_=>{},CancellationToken.None,true);
Console.WriteLine($"Wide rows {flow.Issues?.Length} locations {flow.Spots?.Length} pages {flow.Spots?.Max(s=>s.Page)}");
Check(flow.Ok&&flow.Issues?.Any(i=>i.Line==131)==true,"overflow leads to the correct row");
Check(flow.Spots?.Any(s=>s.Page==1&&s.X>.49&&s.Line>3)==true&&flow.Spots.Any(s=>s.Page==2&&s.X<.5),"second column and later page");
Check(flow.Spots!.Count(s=>s.Line is >0 and <130&&s.Line%2==0)==0,"skip blank lines");
Check(!Directory.EnumerateFiles(dir,"*.synctex",SearchOption.AllDirectories).Any(),"no path metadata outside staging");
Console.WriteLine("Full local compilation checks passed: "+n);
