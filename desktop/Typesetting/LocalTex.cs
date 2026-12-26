using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using System.ComponentModel;
using System.Security.Cryptography;

namespace PaperLume;

// The editor provides a constrained article body. Only this code supplies
// engine switches, preamble, directories and the names of files to open.
internal sealed partial class LocalTex(string root) : IDisposable
{
    internal const int MaxLength=1_500_000;
    internal sealed record Report(bool Ok,string Token,int Passes,long Ms,int Line,string Error,string Detail,string[] Warnings,bool Cached=false,Spot[]? Spots=null,ProofIssue[]? Issues=null);
    readonly SemaphoreSlim gate=new(1,1);
    readonly Dictionary<string,Report> recent=new(StringComparer.Ordinal);
    readonly object sync=new();
    readonly string session=Guid.NewGuid().ToString("N");
    bool disposed;
    public string Proofs => Path.Combine(root,"private","proofs",session);
    internal const string Start="""
        \documentclass[11pt,a4paper]{article}
        \usepackage{fontspec}
        \usepackage{xeCJK}
        \usepackage{amsmath,amssymb}
        \usepackage{graphicx}
        \usepackage{url}
        \setlength{\textwidth}{161mm}
        \setlength{\columnsep}{6mm}
        \setlength{\textheight}{240mm}
        \setlength{\oddsidemargin}{-0.9mm}
        \setlength{\evensidemargin}{-0.9mm}
        \setlength{\topmargin}{-10mm}
        \setlength{\headheight}{12pt}
        \setlength{\headsep}{9pt}
        \setlength{\parindent}{1.5em}
        \setlength{\parskip}{.26em}
        \setlength{\emergencystretch}{2em}
        \linespread{1.16}
        \setmainfont{Times New Roman}
        \setCJKmainfont[BoldFont=SimHei,ItalicFont=KaiTi]{SimSun}
        \setCJKsansfont{SimHei}
        \setCJKmonofont{SimSun}
        \providecommand{\toprule}{\hline}
        \providecommand{\midrule}{\hline}
        \providecommand{\bottomrule}{\hline}
        \providecommand{\bm}[1]{\boldsymbol{#1}}
        \providecommand{\mathds}[1]{\mathbb{#1}}
        \providecommand{\R}{\mathbb{R}}
        \providecommand{\N}{\mathbb{N}}
        \providecommand{\E}{\mathbb{E}}
        \providecommand{\argmax}{\operatorname*{arg\,max}}
        \providecommand{\argmin}{\operatorname*{arg\,min}}
        \date{}
        \begin{document}
        """;
    static readonly int Header=Start.Count(x=>x=='\n')+1;
    // Use the same number of preamble lines so diagnostics and source positions
    // always map to the original manuscript in both built-in layouts.
    static readonly string Columns=Start.Replace("[11pt,a4paper]","[10pt,a4paper,twocolumn]")
        .Replace("{161mm}","{170mm}").Replace("{-0.9mm}","{-5.4mm}")
        .Replace(@"\linespread{1.16}",@"\linespread{1.08}");
    internal static string MakeDocument(string body,bool columns=false) =>
        (columns?Columns:Start).ReplaceLineEndings("\n")+"\n"+body.ReplaceLineEndings("\n")+"\n\\end{document}\n";
    static HashSet<string> Words(string words)=>new(words.Split((char[]?)null,StringSplitOptions.RemoveEmptyEntries),StringComparer.Ordinal);
    static readonly HashSet<string> Environments=Words("""
        abstract equation equation* align align* aligned alignedat alignat alignat* gather gathered gather*
        split multline multline* math displaymath array cases smallmatrix matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix
        itemize enumerate description center flushleft flushright quote quotation verse tabular tabular*
        table table* figure figure* minipage thebibliography titlepage
        """);
    static readonly HashSet<string> Commands=Words("""
        begin end title author thanks and date today maketitle tableofcontents listoffigures listoftables
        part section subsection subsubsection paragraph subparagraph appendix
        footnote footnotemark footnotetext caption label ref eqref pageref cite nocite bibitem url
        item centering raggedright raggedleft hline cline toprule midrule bottomrule multicolumn
        text textnormal textbf textit textsf texttt textrm textsl textsc emph underline mbox fbox
        textsuperscript textsubscript textbackslash textasciitilde textasciicircum textendash textemdash
        textquotedblleft textquotedblright textless textgreater textbar ldots dots vdots cdots ddots
        LaTeX TeX copyright P S dag ddag par noindent indent newline linebreak pagebreak
        newpage clearpage hspace vspace hfill vfill medskip bigskip smallskip thinspace quad qquad
        small footnotesize scriptsize large Large LARGE huge Huge tiny normalsize bfseries itshape
        rmfamily sffamily ttfamily scshape upshape normalfont linewidth textwidth columnwidth
        baselineskip rule strut phantom hphantom vphantom smash
        mathrm mathsf mathit mathtt mathnormal mathcal mathbf mathbb mathds mathfrak boldsymbol bm
        mathop mathbin mathrel mathord mathopen mathclose mathpunct mathinner operatorname
        rm bf it sf cal displaystyle textstyle scriptstyle scriptscriptstyle
        alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda
        mu nu xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
        Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
        frac dfrac tfrac cfrac binom dbinom tbinom sqrt root over choose atop substack
        sum prod coprod int iint iiint iiiint idotsint oint limits nolimits bigcup bigcap bigvee bigwedge
        bigoplus bigotimes bigodot biguplus bigsqcup lim liminf limsup sup inf min max arg argmax argmin
        exp log ln lg sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth det dim gcd hom
        ker deg Pr mod bmod pmod pod
        left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr
        langle rangle lceil rceil lfloor rfloor lvert rvert lVert rVert vert Vert lbrace rbrace
        overline underline overbrace underbrace hat widehat bar vec dot ddot dddot acute grave check
        tilde widetilde breve overleftarrow overrightarrow underleftarrow underrightarrow stackrel
        times cdot centerdot ast star circ bullet div pm mp oplus ominus otimes oslash odot setminus
        cup cap sqcup sqcap wedge vee uplus le ge leq geq geqslant leqslant neq ne equiv approx approxeq
        sim simeq cong asymp propto prec succ preceq succeq ll gg lesssim gtrsim doteq
        to gets rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow longrightarrow
        longleftarrow Longrightarrow Longleftarrow longleftrightarrow Longleftrightarrow
        mapsto longmapsto implies iff xrightarrow xleftarrow hookrightarrow
        rightleftharpoons uparrow downarrow updownarrow nearrow searrow nwarrow swarrow
        in ni notin subset subseteq supset supseteq nsubseteq subsetneq not perp parallel mid nmid
        forall exists nexists partial nabla emptyset varnothing infty ell imath jmath Re Im angle
        triangle triangleq square Box blacksquare diamond checkmark top bot neg land lor lnot
        therefore because hbar prime aleph wp colon backslash
        boxed tag notag nonumber overset underset genfrac R N E
        """);

    static readonly Regex Control=new(@"\\([a-zA-Z@]+|.)",RegexOptions.CultureInvariant|RegexOptions.NonBacktracking);
    static readonly Regex EnvName=new(@"^\{([a-zA-Z]+\*?)\}",RegexOptions.CultureInvariant);
    static readonly Regex Label=new(@"^\{[a-zA-Z0-9_.:+, /-]{1,4096}\}",RegexOptions.CultureInvariant);
    internal static (int line,string error) Validate(string body)
    {
        if(string.IsNullOrWhiteSpace(body)||body.Length>MaxLength)return(1,"稿件为空或超过本地编译长度。");
        if(SensitiveText.Detected(body))return(1,"检测到疑似凭据，已停止处理。");
        int line=0,commands=0,figures=0;
        foreach(var s in body.ReplaceLineEndings("\n").Split('\n')){
            line++;
            if(s.Length>32000)return(line,"单行过长，请将长段落分行。");
            if(s.Any(ch=>char.IsControl(ch)&&ch!='\t')||s.Contains("^^",StringComparison.Ordinal))
                return(line,"本地编译不支持控制字符或 TeX 转义编码。");
            // Inspect comments too. TeX input cannot define its own macros,
            // change catcodes, input files or introduce packages.
            for(int i=0;i<s.Length;){
                var start=s.IndexOf('\\',i);
                if(start<0)break;
                var m=Control.Match(s,start);
                if(!m.Success||m.Index!=start)return(line,"本行末尾有未完成的命令。");
                i=start+m.Length;
                if(++commands>90000)return(line,"命令数量超出本机预览上限。");
                var cmd=m.Groups[1].Value;
                if(cmd.Length==1&&@"\%&_$#{} ,;:!|()[]~^-'""=/.".Contains(cmd[0]))continue;
                if(cmd=="includegraphics"){
                    if(Figures.Reference(s)==null)return(line,"请用“插图”按钮选择本机图片，单独一行并保留插入的图片编号。");
                    if(++figures>80)return(line,"本机一次最多排版 80 处插图。");
                    break;
                }
                if(!Commands.Contains(cmd))return(line,"内置模板暂不支持 \\"+cmd[..Math.Min(cmd.Length,52)]+"。");
                if(cmd is "begin" or "end"){
                    var env=EnvName.Match(s[i..].TrimStart());
                    if(!env.Success||!Environments.Contains(env.Groups[1].Value))
                        return(line,"该环境超出本机文章模板的支持范围。请只输入正文与常用数学、图表环境。");
                }else if(cmd is "ref" or "eqref" or "pageref" or "label" or "bibitem" or "cite"){
                    if(!Label.IsMatch(s[i..].TrimStart()))return(line,"引用标签请使用英文字母、数字或短横线等常规字符。");
                }
            }
        }
        return(0,"");
    }

    // Locate the engine without invoking a shell or resolving working-directory executables.
    internal static string? Engine()
    {
        var dirs=(Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator)
         .Select(s=>s.Trim().Trim('"')).ToList();
        foreach(string prefix in new[]{
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs"),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)}) {
            dirs.Add(Path.Combine(prefix,"MiKTeX","miktex","bin","x64"));
        }
        return dirs.Where(s=>Path.IsPathFullyQualified(s)&&!s.StartsWith(@"\\"))
            .Select(s=>Path.Combine(s,"xelatex.exe")).FirstOrDefault(File.Exists);
    }
    static string DirectoryAt(string parent,string name){
        var d=Directory.CreateDirectory(Path.Combine(parent,name));
        if((d.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("需使用普通磁盘目录。");
        return d.FullName;
    }
    public string Prepare(){
        var local=DirectoryAt(root,"private");
        return DirectoryAt(DirectoryAt(local,"proofs"),session);
    }
    static void Clean(string dir,string expectedParent){
        try{
            var folder=new DirectoryInfo(dir);
            if(folder.Parent?.FullName!=expectedParent || !Regex.IsMatch(folder.Name,"^[0-9a-f]{32}$") ||
              !folder.Exists || (folder.Attributes&FileAttributes.ReparsePoint)!=0)return;
            foreach(var f in folder.EnumerateFiles()){
                if((f.Attributes&FileAttributes.ReparsePoint)==0&&
                   Regex.IsMatch(f.Name,@"^(?:main\.(?:tex|log|aux|toc|out|pdf|lof|lot|xdv|synctex(?:\.gz)?(?:\(busy\))?)|[0-9a-f]{32}\.pdf)$"))f.Delete();
            }
            var images=new DirectoryInfo(Path.Combine(folder.FullName,"figures"));
            if(images.Exists&&images.Parent?.FullName==folder.FullName&&(images.Attributes&FileAttributes.ReparsePoint)==0){
                foreach(var file in images.EnumerateFiles())
                    if((file.Attributes&FileAttributes.ReparsePoint)==0&&Regex.IsMatch(file.Name,@"\A[0-9a-f]{64}\.png\z"))file.Delete();
                images.Delete(false);
            }
            folder.Delete(false);
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    public void Dispose(){
        lock(sync){
            disposed=true;
            recent.Clear();
            Clean(Proofs,Path.Combine(root,"private","proofs"));
        }
    }
    internal byte[] Bytes(string token){
        lock(sync){
            if(!recent.Values.Any(r=>r.Token==token)||!Regex.IsMatch(token,"^[0-9a-f]{32}$"))
                throw new ArgumentException("此预览已过期，请重新编译。");
            return File.ReadAllBytes(Path.Combine(Proofs,token+".pdf"));
        }
    }
    static async Task<string> Collect(StreamReader reader,CancellationToken ct)
    {
        // Retain only the end of compiler output in memory. Never forward the
        // full log, source lines, absolute paths or environment to the UI.
        StringBuilder text=new(32768);
        char[] buffer=new char[4096];
        int count;
        while((count=await reader.ReadAsync(buffer.AsMemory(),ct))!=0){
            text.Append(buffer,0,count);
            if(text.Length>65536)text.Remove(0,text.Length-32768);
        }
        return text.ToString();
    }
    static async Task<(int code,string log)> Run(string exe,string dir,CancellationToken ct)
    {
        var config=new ProcessStartInfo(exe){
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true,WorkingDirectory=dir,
            StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        foreach(var key in config.Environment.Keys.ToArray()){
            if(!Regex.IsMatch(key,@"^(?:APPDATA|LOCALAPPDATA|PROGRAMDATA|USERPROFILE|PROGRAMFILES|PROGRAMFILES\(X86\)|SYSTEMROOT|WINDIR|HOMEDRIVE|HOMEPATH|COMPUTERNAME|USERNAME|TEMP|TMP|ALLUSERSPROFILE|ProgramW6432|PROCESSOR_ARCHITECTURE|SystemDrive)$",
                RegexOptions.IgnoreCase|RegexOptions.CultureInvariant))config.Environment.Remove(key);
        }
        var bin=Path.GetDirectoryName(exe)!;
        config.Environment["PATH"]=bin+Path.PathSeparator+Environment.SystemDirectory;
        config.Environment["openin_any"]="p";
        config.Environment["openout_any"]="p";
        config.Environment["shell_escape"]="f";
        config.Environment["MIKTEX_ENABLEINSTALLER"]="0";
        var miktex=bin.Contains("miktex",StringComparison.OrdinalIgnoreCase);
        string[] args=miktex?["-disable-installer","-disable-write18","-c-style-errors"]:
            ["-no-shell-escape","-file-line-error","-no-mktex=tex"];
        foreach(string flag in args)config.ArgumentList.Add(flag);
        foreach(string flag in new[]{"-halt-on-error","-interaction=nonstopmode","-synctex=-1","main.tex"})
            config.ArgumentList.Add(flag);
        using var process=new Process{StartInfo=config};
        if(!process.Start())throw new InvalidOperationException("无法启动 XeLaTeX。");
        process.StandardInput.Close();
        try{
            try{process.PriorityClass=ProcessPriorityClass.BelowNormal;}catch(Win32Exception){}
            var stdout=Collect(process.StandardOutput,ct);
            var stderr=Collect(process.StandardError,ct);
            await Task.WhenAll(stdout,stderr,process.WaitForExitAsync(ct));
            return(process.ExitCode,await stdout+"\n"+await stderr);
        }finally{
            try{if(!process.HasExited){process.Kill(entireProcessTree:true);process.WaitForExit(1200);}}catch(Win32Exception){}
        }
    }

    static int Locate(string log){
        var hits=Regex.Matches(log,@"(?m)(?:^.*?main\.tex:|^l\.)(\d+)");
        if(hits.Count>0&&int.TryParse(hits[^1].Groups[1].Value,out int i))return Math.Max(0,i-Header);
        return 0;
    }
    static string Explain(string log)
    {
        if(log.Contains("Missing $ inserted"))return "检查数学模式的 $ 是否成对。普通正文里的下划线请写成 \\_。";
        if(log.Contains("Undefined control sequence"))return "此命令没有定义，请检查命令拼写和当前模板。";
        if(log.Contains("Extra alignment tab")||log.Contains("Misplaced alignment tab"))
            return "检查表格列数与 & 分隔符。正文中的 & 请写成 \\&。";
        if(log.Contains("Missing }")||log.Contains("Extra }")||log.Contains("Runaway argument"))
            return "请检查花括号和参数是否配对。";
        if(log.Contains("Missing \\begin")||log.Contains("ended by")||log.Contains("Bad math environment"))
            return "请检查环境的起止标记和公式分隔符。";
        if(log.Contains("fontspec Error"))return "此电脑没有模板需要的字体。请检查 Times New Roman、SimSun 与 SimHei。";
        var file=Regex.Match(log,@"File .([a-zA-Z0-9_.-]{1,80}\.(?:sty|cls|def)). not found");
        if(file.Success)return "本机缺少 "+file.Groups[1].Value+"。请在 TeX 发行版中安装后重试。";
        if(log.Contains("TeX capacity exceeded"))return "模板容量不足，请检查公式或缩短过长的段落。";
        return "请检查附近的括号、数学模式和环境。";
    }
    static string[] Warnings(string log){
        List<string> issues=[];
        if(log.Contains("undefined references")||log.Contains("undefined citations"))
            issues.Add("含未解析的交叉引用，请核对引用键和标签。");
        if(log.Contains("multiply-defined"))issues.Add("多个标签同名，编号可能不准确。");
        if(log.Contains("Overfull \\hbox")||log.Contains("Overfull \\vbox"))
            issues.Add("有内容超出版心，请检查较宽的公式、表格和链接。");
        if(log.Contains("Missing character:"))issues.Add("当前字体缺少部分字符，请核对 PDF 的字形。");
        if(log.Contains("Rerun to get cross-references right"))
            issues.Add("部分交叉引用还需检查。");
        return issues.ToArray();
    }
    internal async Task<Report> Compile(string body,Action<int> progress,CancellationToken cancel,bool columns=false)
    {
        var watch=Stopwatch.StartNew();
        int passes=0;
        Report Fail(string error,int line=0,string detail="")=>new(false,"",passes,watch.ElapsedMilliseconds,line,error,detail,[]);
        var invalid=Validate(body);
        if(invalid.line!=0)return Fail("请检查第 "+invalid.line+" 行",invalid.line,invalid.error);
        string source=MakeDocument(body,columns);
        string sha=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(source)));
        await gate.WaitAsync(cancel);
        string temp="",staging="";
        try{
            lock(sync){
                if(disposed)throw new OperationCanceledException();
                if(recent.TryGetValue(sha,out var prior)&&File.Exists(Path.Combine(Proofs,prior.Token+".pdf")))
                    return prior with{Cached=true,Ms=watch.ElapsedMilliseconds};
            }
            var exe=Engine();
            if(exe==null)return Fail("未找到 XeLaTeX。",0,"即时预览与源码导出仍可使用。安装含 xeCJK 的 TeX 发行版后可生成 PDF。");
            using var limit=CancellationTokenSource.CreateLinkedTokenSource(cancel);
            limit.CancelAfter(TimeSpan.FromSeconds(55));
            var ct=limit.Token;
            string token=Guid.NewGuid().ToString("N");
            string proofs=Prepare();
            staging=DirectoryAt(Path.Combine(root,"private"),"typeset");
            temp=DirectoryAt(staging,token);
            if(body.Contains(@"\includegraphics",StringComparison.Ordinal)){
                var target=DirectoryAt(temp,"figures");
                foreach(var entry in Figures.Used(root,body)){
                    ct.ThrowIfCancellationRequested();
                    await File.WriteAllBytesAsync(Path.Combine(target,entry.name),entry.bytes,ct);
                }
            }
            await File.WriteAllTextAsync(Path.Combine(temp,"main.tex"),source,new UTF8Encoding(false,true),ct);
            string pdf=Path.Combine(temp,"main.pdf");
            string log="";
            for(int attempt=1;attempt<=3;attempt++){
                passes=attempt;
                progress(passes);
                var result=await Run(exe,temp,ct);
                ct.ThrowIfCancellationRequested();
                log=result.log;
                if(result.code!=0||!File.Exists(pdf)){
                    int row=Locate(log);
                    string title=row>0?"排版在正文第 "+row+" 行附近停止":"本机编译未完成";
                    return Fail(title,row,Explain(log));
                }
                if(new FileInfo(pdf).Length is <64 or >48*1024*1024)return Fail("生成的 PDF 为空或大于 48 MB。");
                if(!log.Contains("Rerun to get cross-references right")&&
                   !(attempt==1&&(log.Contains("undefined references")||body.Contains(@"\tableofcontents"))))break;
            }
            var warnings=Warnings(log);
            var spots=ProofPositions(Path.Combine(temp,"main.synctex"),body,ct);
            var record=new Report(true,token,passes,watch.ElapsedMilliseconds,0,"","",warnings,false,spots,LineWarnings(log));
            lock(sync){
                if(disposed)throw new OperationCanceledException();
                File.Move(pdf,Path.Combine(proofs,token+".pdf"));
                recent[sha]=record;
                if(recent.Count>4){
                    var old=recent.First();
                    recent.Remove(old.Key);
                    try{File.Delete(Path.Combine(proofs,old.Value.Token+".pdf"));}catch(IOException){}
                }
            }
            return record;
        }catch(OperationCanceledException)when(!cancel.IsCancellationRequested){
            return Fail("本机编译超时。",0,"已停止本次排版。可检查公式或分章节尝试。");
        }catch(Figures.FigureError e){return Fail("请检查第 "+e.Line+" 行",e.Line,e.Message);}
        catch(Win32Exception){return Fail("无法启动本机 XeLaTeX，请核对安装路径。");}
        finally{
            if(temp!="")Clean(temp,staging);
            gate.Release();
        }
    }
}
