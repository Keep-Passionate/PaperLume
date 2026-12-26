using System.ComponentModel;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

/// <summary>
/// A read-only view of a commit. Remote objects live in an app-owned bare
/// repository. The model never gets a Git process, token, path or command.
/// </summary>
internal sealed class RepositoryReader(string dataRoot)
{
    internal sealed record Choice(string Repo, string Branch, string Folder);
    internal sealed record Tree(string Repo, string Branch, string Commit, string[] Paths, bool Local, bool Truncated);
    internal sealed record Preview(string Path, string Commit, string Text, bool Truncated, int Redacted);
    record Source(string Folder, string Url, string Commit, Dictionary<string,string> Files, Tree Index);
    internal sealed record Change(string Path,string Status);
    internal sealed record Changes(string Previous,string Head,Change[] Entries,bool Truncated);
    readonly SemaphoreSlim gate = new(1,1);
    // Keep the project and manuscript panels usable at the same time.
    readonly List<Source> sources=new(4);
    string Root => Path.Combine(dataRoot, "private");
    string Preference => Path.Combine(Root, "writing-source.json");
    const int MaxFiles = 30000;
    const int MaxBytes = 512 * 1024;
    static readonly UTF8Encoding Utf8 = new(false, true);
    static readonly Regex Hash = new(@"^[a-f0-9]{40}(?:[a-f0-9]{24})?\z");
    static readonly Regex Repo = new(@"^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}\z");
    static readonly Regex Skip = new(@"(^|/)(?:\.|node_modules/|vendor/|build/|dist/|bin/|obj/|sealed(?:[-_/]|$)|hidden_eval|heldout|test_labels|secrets?/|credentials?/)|(?:^|[-_./])(?:passwords?|secrets?|credentials?|env|tokens?|key|keys|api[-_]?key|id_rsa|auth|sealed|private_key)(?=[.\-_/]|$)|\.min\.", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly HashSet<string> Types = new(
        [".md",".mdx",".rst",".tex",".bib",".py",".r",".rs",".jl",".java",".go",".toml",".ts",".tsx",".js",".c",".cpp",".h",".cs",".json",".yaml",".yml",".txt",".tsv",".csv",".sh",".typ"],
        StringComparer.OrdinalIgnoreCase);
    internal static bool Eligible(string path) =>
        path.Length is >0 and <=420 && !path.StartsWith('/') && !path.Contains('\\') &&
        !path.Any(char.IsControl) && !Skip.IsMatch(path) && Types.Contains(Path.GetExtension(path)) &&
        !SensitiveText.Detected(path);

    internal static string ValidateRepo(string value)
    {
        var name=Regex.Replace(value.Trim(),@"^https://github\.com/","",RegexOptions.IgnoreCase).TrimEnd('/');
        if(name.EndsWith(".git",StringComparison.OrdinalIgnoreCase))name=name[..^4];
        if(!Repo.IsMatch(name) || name.Contains("..") || name.EndsWith('.') || SensitiveText.Detected(name))
            throw new ArgumentException("请输入 GitHub 的组织名或用户名和仓库名，例如 owner/repo。请勿输入令牌。");
        return name;
    }

    internal static string ValidateBranch(string value)
    {
        var branch=value.Trim();
        if(branch.Length!=0 && (!Regex.IsMatch(branch,@"^[A-Za-z0-9_][A-Za-z0-9_./-]{0,149}\z")
           || branch.Contains("..") || branch.Contains("//") || branch.Contains("/.") || branch.EndsWith(".lock") ||
           branch.EndsWith('.') || branch.EndsWith('/') || SensitiveText.Detected(branch)))
            throw new ArgumentException("分支格式不支持。可留空读取远端默认分支。");
        return branch;
    }

    Choice? Last()
    {
        try {
            if(!File.Exists(Preference) || new FileInfo(Preference).Length>8000) return null;
            return JsonSerializer.Deserialize<Choice>(File.ReadAllText(Preference));
        } catch { return null; }
    }
    internal object PreferenceInfo()
    {
        var last=Last();
        return new {repo=last?.Repo??"",branch=last?.Branch??"",local=last?.Folder?.Length>0};
    }
    internal async Task<Tree> Connect(string repo,string branch,string? local,CancellationToken ct,string cachedCommit="",bool saveChoice=true)
    {
        await gate.WaitAsync(ct);
        try {
            if(local=="saved")local=Last()?.Folder??throw new InvalidOperationException("请重新选择本地仓库。");
            Directory.CreateDirectory(Root);
            string folder, url="", rev;
            bool isLocal=local!=null;
            if(isLocal) {
                if(string.IsNullOrWhiteSpace(local) || !Path.IsPathFullyQualified(local) || local.StartsWith(@"\\") ||
                    !Path.Exists(Path.Combine(local,".git")))throw new ArgumentException("请选择已有 Git 仓库的根文件夹。");
                folder=Path.GetFullPath(local);
                repo="";
                var origin=(await Git(folder,"",ct,4096,true,"config","--local","--get","remote.origin.url")).Trim();
                var match=Regex.Match(origin,@"^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([^:\s]+)$",RegexOptions.IgnoreCase);
                if(match.Success)try{repo=ValidateRepo(match.Groups[1].Value);}catch(ArgumentException){}
                branch=(await Git(folder,"",ct,512,true,"symbolic-ref","-q","--short","HEAD")).Trim();
                if(SensitiveText.Detected(branch))branch="";
                rev="HEAD";
            } else {
                repo=ValidateRepo(repo); branch=ValidateBranch(branch);
                url="https://github.com/"+repo+".git";
                var key=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(url.ToLowerInvariant())));
                folder=Directory.CreateDirectory(Path.Combine(Root,"repos",key)).FullName;
                if((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)throw new InvalidOperationException("请选择普通磁盘目录。");
                if(!File.Exists(Path.Combine(folder,"HEAD")))
                    await Git(folder,"",ct,4096,false,"init","--bare","--quiet","--template=");
                if(cachedCommit!="") {
                    if(!Hash.IsMatch(cachedCommit))throw new ArgumentException("请检查提交编号。");
                    var hit=sources.Find(x=>x.Commit==cachedCommit&&x.Folder==folder&&x.Url==url);
                    if(hit!=null) {
                        sources.Remove(hit);
                        sources.Insert(0,hit);
                        return hit.Index with { Branch=branch };
                    }
                    rev=cachedCommit;
                }else{
                    // Keep independently selected branches reachable, even across maintenance.
                    var branchKey=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(branch)));
                    rev="refs/paperlume/snapshots/"+branchKey;
                    var target=branch.Length==0?"HEAD":"refs/heads/"+branch;
                    await Git(folder,url,ct,8192,false,"fetch","--depth=1","--quiet","--filter=blob:none","--no-tags",
                        "--no-recurse-submodules","--no-write-fetch-head","--no-auto-maintenance","origin","+"+target+":"+rev);
                }
            }
            // A saved tree must open offline. Fetch a missing blob only when
            // the user requests a particular file in the preview dialog.
            var treeUrl=cachedCommit.Length==0?url:"";
            var commit=(await Git(folder,treeUrl,ct,512,false,"rev-parse","--verify",rev+"^{commit}")).Trim();
            if(!Hash.IsMatch(commit)) throw new InvalidOperationException("未能定位该提交。");
            var tree=await Git(folder,treeUrl,ct,32*1024*1024,false,"ls-tree","-r","-z","--full-tree",commit);
            Dictionary<string,string> files=new(StringComparer.Ordinal);
            bool truncated=false;
            foreach(var entry in tree.Split('\0',StringSplitOptions.RemoveEmptyEntries)) {
                var tab=entry.IndexOf('\t');
                if(tab<0) continue;
                var fields=entry[..tab].Split(' ');
                if(fields.Length!=3 || fields[0] is not ("100644" or "100755") || fields[1]!="blob" || !Hash.IsMatch(fields[2]))continue;
                var path=entry[(tab+1)..];
                if(!Eligible(path)) continue;
                if(files.Count>=MaxFiles) {truncated=true;break;}
                files[path]=fields[2];
            }
            ct.ThrowIfCancellationRequested();
            var preference=JsonSerializer.Serialize(new Choice(repo,isLocal?"":branch,isLocal?folder:""));
            if(saveChoice)File.WriteAllText(Preference,preference,Utf8);
            var paths=files.Keys.OrderBy(PathRank).ThenBy(x=>x,StringComparer.OrdinalIgnoreCase).ToArray();
            var index=new Tree(repo,branch,commit,paths,isLocal,truncated);
            sources.RemoveAll(x=>x.Commit==commit&&x.Folder==folder);
            sources.Insert(0,new Source(folder,url,commit,files,index));
            if(sources.Count>4)sources.RemoveAt(4);
            return index;
        } finally {gate.Release();}
    }

    internal sealed record BranchHead(string Name,string Head);
    internal static BranchHead[] BranchNames(string raw)
    {
        List<BranchHead> heads=new();
        const string prefix="refs/heads/";
        foreach(var line in raw.Split('\n',StringSplitOptions.RemoveEmptyEntries)){
            var items=line.TrimEnd('\r').Split('\t');
            if(items.Length!=2||!Hash.IsMatch(items[0])||!items[1].StartsWith(prefix,StringComparison.Ordinal))continue;
            string branch=items[1][prefix.Length..];
            try{
                if(branch!=""&&ValidateBranch(branch)==branch)heads.Add(new(branch,items[0]));
            }catch(ArgumentException){}
            if(heads.Count==1500)break;
        }
        return heads.ToArray();
    }

    internal async Task<BranchHead[]> Branches(string repository,CancellationToken ct)
    {
        string url="https://github.com/"+ValidateRepo(repository)+".git";
        var key=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(url.ToLowerInvariant())));
        var folder=Path.Combine(Root,"repos",key);
        if(!File.Exists(Path.Combine(folder,"HEAD"))||(File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)
            throw new InvalidOperationException("请先同步项目仓库。");
        // A name lookup never checks out branches or downloads file contents.
        var raw=await Git(folder,url,ct,2*1024*1024,false,"ls-remote","--refs","--heads","origin");
        return BranchNames(raw);
    }

    static int PathRank(string path)
    {
        var name=Path.GetFileName(path).ToLowerInvariant();
        if(name=="readme.md")return path.Contains('/')?1:0;
        return Path.GetExtension(path).ToLowerInvariant() switch {".md" or ".tex"=>2,".rst" or ".bib"=>3,_=>4};
    }

    // Compare the two filtered trees locally. Omitted paths in a truncated index
    // cannot prove that a file was added or deleted. Never fetch blobs here.
    internal static Change[] Differences(IReadOnlyDictionary<string,string> before,IReadOnlyDictionary<string,string> now,
        bool partialBefore,bool partialNow)
    {
        var changes=new List<Change>();
        foreach(var (path,sha) in now){
            if(before.TryGetValue(path,out var prior)){
                if(sha!=prior)changes.Add(new Change(path,"modified"));
            }else if(!partialBefore)changes.Add(new Change(path,"added"));
        }
        if(!partialNow)
            foreach(var path in before.Keys)
                if(!now.ContainsKey(path))changes.Add(new Change(path,"removed"));
        return changes.OrderBy(x=>PathRank(x.Path)).ThenBy(x=>x.Path,StringComparer.OrdinalIgnoreCase).ToArray();
    }

    internal async Task<Changes> Compare(string repo,string branch,string previous,string head,CancellationToken ct)
    {
        if(!Hash.IsMatch(previous)||!Hash.IsMatch(head)||head==previous)
            throw new InvalidOperationException("尚无两次不同的提交可比较。");
        var old=await Connect(repo,branch,null,ct,previous,saveChoice:false);
        var current=await Connect(repo,branch,null,ct,head,saveChoice:false);
        await gate.WaitAsync(ct);
        try{
            var url="https://github.com/"+current.Repo+".git";
            var before=sources.Find(s=>s.Commit==old.Commit&&s.Url==url);
            var now=sources.Find(s=>s.Commit==current.Commit&&s.Url==url);
            if(before==null||now==null)throw new InvalidOperationException("提交清单已更新，请重试。");
            var entries=Differences(before.Files,now.Files,old.Truncated,current.Truncated);
            ct.ThrowIfCancellationRequested();
            return new Changes(old.Commit,current.Commit,entries,old.Truncated||current.Truncated);
        }finally{gate.Release();}
    }

    internal async Task<Preview> Read(string commit,string path,CancellationToken ct,string? repo=null)
    {
        await gate.WaitAsync(ct);
        try {
            var s=sources.Find(t=>t.Commit==commit&&(repo==null||t.Url=="https://github.com/"+repo+".git"));
            if(s==null || s.Commit!=commit || !s.Files.TryGetValue(path,out var sha))
                throw new InvalidOperationException("文件清单已变化，请重新选择文件。");
            var raw=await Git(s.Folder,s.Url,ct,MaxBytes,false,"cat-file","blob",sha);
            if(raw.Contains('\0')||raw.StartsWith("version https://git-lfs.github.com/spec/"))throw new InvalidOperationException("无法预览二进制或 LFS 文件。");
            return Sanitize(path,commit,raw);
        } finally {gate.Release();}
    }

    internal static Preview Sanitize(string path,string commit,string raw)
    {
        var lines=raw.ReplaceLineEndings("\n").Split('\n');
        int redacted=0,length=0;
        bool truncated=false,block=false;
        List<string> safe=new();
        foreach(var line in lines) {
            if(safe.Count>=6000 || length>220000){truncated=true;break;}
            if(line.Contains("-----BEGIN ")&&line.Contains("PRIVATE KEY-----"))block=true;
            if(block || SensitiveText.Detected(line)) {safe.Add("[已隐藏可能含凭据的行]");redacted++;}
            else if(line.Length>6000) {safe.Add("[此行过长，已省略]");truncated=true;}
            else {safe.Add(line);length+=line.Length;}
            if(line.Contains("-----END ")&&line.Contains("PRIVATE KEY-----"))block=false;
        }
        return new Preview(path,commit,string.Join('\n',safe),truncated,redacted);
    }


    static string Executable()
    {
        string exe=OperatingSystem.IsWindows()?"git.exe":"git";
        foreach(string entry in (Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator)) {
            var dir=entry.Trim().Trim('"');
            if(!Path.IsPathFullyQualified(dir) || dir.StartsWith(@"\\"))continue;
            var candidate=Path.Combine(dir,exe);
            if(File.Exists(candidate))return candidate;
        }
        throw new InvalidOperationException("请先安装 Git for Windows 并重启应用，或将资料作为本地笔记粘贴。");
    }

    static async Task<string> Git(string folder,string url,CancellationToken ct,int max,bool optional,params string[] args)
    {
        ProcessStartInfo start=new(Executable()) {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=folder,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
        };
        foreach(string key in start.Environment.Keys.ToArray())
            if(Regex.IsMatch(key,"OPENAI|API_KEY|TOKEN|SECRET|PASSWORD|^GIT|^GCM|^SSH_|^GH_|^PAPERLUME",RegexOptions.IgnoreCase))
                start.Environment.Remove(key);
        start.Environment["GIT_CONFIG_NOSYSTEM"]="1";
        start.Environment["GIT_CONFIG_GLOBAL"]=OperatingSystem.IsWindows()?"NUL":"/dev/null";
        start.Environment["GIT_TERMINAL_PROMPT"]="0";
        start.Environment["GCM_INTERACTIVE"]="Never";
        start.Environment["GIT_OPTIONAL_LOCKS"]="0";
        start.Environment["GIT_NO_REPLACE_OBJECTS"]="1";
        start.Environment["GIT_ALLOW_PROTOCOL"]=url.Length>0?"https":"";
        if(url.Length==0) start.Environment["GIT_NO_LAZY_FETCH"]="1";
        start.Environment["LC_ALL"]="C";
        void Config(string pair){start.ArgumentList.Add("-c");start.ArgumentList.Add(pair);}
        Config("core.hooksPath="+(OperatingSystem.IsWindows()?"NUL":"/dev/null"));
        Config("core.fsmonitor=false");
        Config("http.followRedirects=false");
        Config("maintenance.auto=false");
        Config("gc.auto=0");
        if(url.Length>0) {
            Config("credential.helper=");
            Config("credential.helper=manager");
            Config("remote.origin.url="+url);
            Config("remote.origin.promisor=true");
            Config("remote.origin.partialclonefilter=blob:none");
        }
        foreach(string arg in args)start.ArgumentList.Add(arg);
        using Process p=new(){StartInfo=start};
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(90));
        try {
            p.Start();
            p.StandardInput.Close();
            // Never forward Git logs, auth prompts, or raw exceptions to the renderer.
            var errors=p.StandardError.BaseStream.CopyToAsync(Stream.Null,timeout.Token);
            var buffer=new byte[32768];
            using MemoryStream result=new();
            while(true) {
                int n=await p.StandardOutput.BaseStream.ReadAsync(buffer,timeout.Token);
                if(n==0)break;
                if(result.Length+n>max)throw new InvalidOperationException(max==MaxBytes?
                    "文件超过 512 KiB，请选取更小的记录或摘要。":"仓库清单过大，请选择一个较小的仓库。");
                result.Write(buffer,0,n);
            }
            await Task.WhenAll(p.WaitForExitAsync(timeout.Token),errors);
            if(p.ExitCode!=0) {
                if(optional)return "";
                throw new InvalidOperationException(url.Length==0?
                    "未能读取本地提交，请检查所选仓库是否有完整提交。":
                    "GitHub 读取失败。请检查网络、仓库和分支，并确认 Git Credential Manager 已有该私库的读取权限。");
            }
            return Utf8.GetString(result.GetBuffer(),0,(int)result.Length);
        } catch (DecoderFallbackException){throw new InvalidOperationException("文件不是可预览的 UTF-8 文本。");}
        catch(Win32Exception){throw new InvalidOperationException("无法启动 Git。请检查 Git for Windows 安装。");}
        catch(OperationCanceledException) when (!ct.IsCancellationRequested){throw new TimeoutException("等待 GitHub 超时。可在本地选择已克隆的仓库。");}
        finally {try{if(!p.HasExited)p.Kill(entireProcessTree:true);}catch{}}
    }
}
