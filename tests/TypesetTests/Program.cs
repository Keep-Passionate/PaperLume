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
Console.WriteLine("Constrained article tests passed: "+n);
if(!args.Contains("--compile"))return;
var dir=Path.GetFullPath(Path.Combine("work","tex-tests",Guid.NewGuid().ToString("N")));
Directory.CreateDirectory(dir);
using var tex=new LocalTex(dir);
var report=await tex.Compile(sample,p=>Console.WriteLine("Compiling pass "+p),CancellationToken.None);
Console.WriteLine($"success {report.Ok} passes {report.Passes} ms {report.Ms} warnings {report.Warnings.Length} error {report.Error} {report.Detail}");
Check(report.Ok&&report.Passes>=2&&report.Warnings.Length==0,"cross references");
var pdf=tex.Bytes(report.Token);
Check(pdf.Length>4000&&pdf.AsSpan(0,5).SequenceEqual("%PDF-"u8),"file");
File.WriteAllBytes(Path.Combine(dir,"proof.pdf"),pdf);
var again=await tex.Compile(sample,p=>throw new Exception("cache miss"),CancellationToken.None);
Check(again.Cached&&again.Token==report.Token,"reuse");
Console.WriteLine("cached ms "+again.Ms+" bytes "+pdf.Length);
var failed=await tex.Compile("First line.\n\nsecond & third",_=>{},CancellationToken.None);
Console.WriteLine($"Deliberate error at line {failed.Line}. {failed.Detail}");
Check(!failed.Ok&&failed.Line==3,"line number");
Check(tex.Bytes(report.Token).Length==pdf.Length,"last successful proof");
var blocked=await tex.Compile(@"\input{unavailable}",_=>throw new Exception("unsafe"),CancellationToken.None);
Check(!blocked.Ok&&blocked.Passes==0,"preflight");
Console.WriteLine("Full local compilation checks passed: "+n);
