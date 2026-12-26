using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

// Read public source text for an explicit paper link. No git checkout, no
// credential manager and no shared state with the user's project repositories.
internal sealed class PublicCode(string dataRoot,HttpClient? transport=null)
{
    internal sealed record Ref(string Repo,string Commit);
    internal sealed record Entry(string Path,string Blob,int Bytes);
    internal sealed record Index(Entry[] Files,bool Truncated);
    sealed record Catalog(string Repo,string Commit,string[] Paths,bool Truncated,bool Cached);
    static readonly HttpClient Client=new(new SocketsHttpHandler{
        AllowAutoRedirect=false,UseCookies=false,Credentials=null,
        AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate,
        ConnectTimeout=TimeSpan.FromSeconds(10),PooledConnectionLifetime=TimeSpan.FromMinutes(8)
    });
    static readonly Regex Link=new(@"^https://github\.com/([A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100})/tree/([a-f0-9]{40})/?\z");
    static readonly Regex Hash=new(@"^[a-f0-9]{40}\z");
    static readonly UTF8Encoding Utf8=new(false,true);
    const int FileLimit=512*1024;
    const int TreeLimit=8*1024*1024;
    const int MaxFiles=30000;

    internal static Ref Parse(string link)
    {
        var m=Link.Match(link);
        if(!m.Success||RepositoryReader.ValidateRepo(m.Groups[1].Value)!=m.Groups[1].Value)
            throw new ArgumentException("请使用指向公开 GitHub 仓库完整提交号的链接。");
        return new(m.Groups[1].Value,m.Groups[2].Value);
    }
    internal static Index Filter(JsonElement json)
    {
        if(!json.TryGetProperty("tree",out var entries)||entries.ValueKind!=JsonValueKind.Array)
            throw new InvalidOperationException("GitHub 没有返回该版本的文件清单。");
        List<Entry> files=new();
        bool truncated=json.TryGetProperty("truncated",out var partial)&&partial.ValueKind==JsonValueKind.True;
        foreach(var node in entries.EnumerateArray()){
            if(node.GetProperty("type").GetString()!="blob"||node.GetProperty("mode").GetString() is not ("100644" or "100755"))continue;
            var path=node.GetProperty("path").GetString();
            var hash=node.GetProperty("sha").GetString();
            if(path==null||hash==null||!Hash.IsMatch(hash)||!RepositoryReader.Eligible(path)||
               !node.TryGetProperty("size",out var size)||!size.TryGetInt32(out var bytes)||bytes is <1 or >FileLimit)continue;
            if(files.Count>=MaxFiles){truncated=true;break;}
            files.Add(new(path,hash,bytes));
        }
        return new(files.OrderBy(x=>x.Path.Equals("README.md",StringComparison.OrdinalIgnoreCase)?0:1)
            .ThenBy(x=>x.Path,StringComparer.OrdinalIgnoreCase).ToArray(),truncated);
    }

    static T? Local<T>(string path,int limit) where T:class
    {
        try{
            if(!File.Exists(path)||new FileInfo(path).Length>limit||(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)return null;
            return JsonSerializer.Deserialize<T>(File.ReadAllBytes(path));
        }catch(Exception e) when (e is IOException or JsonException or UnauthorizedAccessException){return null;}
    }

    static void Save<T>(string path,T value)
    {
        // Cache failures must not prevent viewing the file.
        try{
            var temp=path+"."+Guid.NewGuid().ToString("N")+".part";
            try{
                File.WriteAllBytes(temp,JsonSerializer.SerializeToUtf8Bytes(value));
                File.Move(temp,path,true);
            }finally{if(File.Exists(temp))File.Delete(temp);}
        }catch(Exception e) when (e is IOException or UnauthorizedAccessException){}
    }
    async Task<byte[]> Request(Ref git,string endpoint,int limit,bool raw,CancellationToken ct)
    {
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(28));
        var token=timeout.Token;
        using var message=new HttpRequestMessage(HttpMethod.Get,"https://api.github.com/repos/"+git.Repo+"/git/"+endpoint);
        message.Headers.UserAgent.ParseAdd("PaperLume");
        message.Headers.Accept.ParseAdd(raw?"application/vnd.github.raw+json":"application/vnd.github+json");
        try{
            using var response=await (transport??Client).SendAsync(message,HttpCompletionOption.ResponseHeadersRead,token);
            if(response.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests)
                throw new InvalidOperationException("GitHub 暂时限制公开读取。可先查看本地已打开的文件，或从原始来源访问。");
            if(!response.IsSuccessStatusCode)throw new InvalidOperationException("暂时无法公开读取该提交。请核对原始来源。");
            if(response.Content.Headers.ContentLength>limit)throw new InvalidOperationException("内容较大，请到原始来源阅读。");
            await using var stream=await response.Content.ReadAsStreamAsync(token);
            using MemoryStream contents=new();
            byte[] buffer=new byte[32768];
            int n;
            while((n=await stream.ReadAsync(buffer,token))>0){
                if(contents.Length+n>limit)throw new InvalidOperationException("内容较大，请到原始来源阅读。");
                contents.Write(buffer,0,n);
            }
            return contents.ToArray();
        }catch(OperationCanceledException)when(!ct.IsCancellationRequested){
            throw new TimeoutException("读取公开代码超时。已打开的文件仍可离线查看。");
        }catch(Exception e)when(e is HttpRequestException or IOException){
            throw new InvalidOperationException("暂时无法连接 GitHub。请检查网络，或稍后重试。");
        }
    }
    internal async Task<object> Open(string link,string? path,CancellationToken ct)
    {
        var git=Parse(link);
        var name=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(git.Repo.ToLowerInvariant()+"/"+git.Commit)));
        var root=Path.Combine(dataRoot,"private","paper-code");
        var folder=Path.Combine(root,name);
        foreach(var part in new[]{Path.Combine(dataRoot,"private"),root,folder})
            if((Directory.CreateDirectory(part).Attributes&FileAttributes.ReparsePoint)!=0)
                throw new InvalidOperationException("请使用本机普通目录保存文件。");
        var location=Path.Combine(folder,"index-v1.json");
        var tree=Local<Index>(location,2*TreeLimit);
        bool cached=tree?.Files!=null;
        if(!cached){
            var bytes=await Request(git,"trees/"+git.Commit+"?recursive=1",TreeLimit,false,ct);
            using var json=JsonDocument.Parse(bytes);
            tree=Filter(json.RootElement);
            ct.ThrowIfCancellationRequested();
            Save(location,tree);
        }
        var files=tree!.Files;
        if(path==null)return new Catalog(git.Repo,git.Commit,files.Select(f=>f.Path).ToArray(),tree.Truncated,cached);
        var file=files.FirstOrDefault(f=>f.Path==path);
        if(file==null||!RepositoryReader.Eligible(path)||!Hash.IsMatch(file.Blob)||file.Bytes is <1 or >FileLimit)
            throw new ArgumentException("请选择清单内可读的文件。");
        var target=Path.Combine(folder,file.Blob+".json");
        var prior=Local<RepositoryReader.Preview>(target,FileLimit*6);
        if(prior?.Commit==git.Commit&&prior.Text!=null)return prior with { Path=path };
        var data=await Request(git,"blobs/"+file.Blob,file.Bytes,true,ct);
        if(data.Length!=file.Bytes)throw new InvalidOperationException("文件长度与清单不符，已取消保存。");
        string text;
        try{text=Utf8.GetString(data).TrimStart('\uFEFF');}
        catch(DecoderFallbackException){throw new InvalidOperationException("该文件不是 UTF-8 文本。");}
        if(text.Contains('\0')||text.StartsWith("version https://git-lfs.github.com/spec/"))
            throw new InvalidOperationException("请选择普通源文件。");
        var safe=RepositoryReader.Sanitize(path,git.Commit,text);
        ct.ThrowIfCancellationRequested();
        Save(target,safe);
        return safe;
    }
}
