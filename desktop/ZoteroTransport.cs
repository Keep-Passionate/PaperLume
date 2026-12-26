using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

// Dedicated loopback transport. It has no reference to OpenAI or Git secrets.
// No forwarding to the Web API, proxy, redirects or cookies.
internal sealed class ZoteroTransport(Func<string,string> readKey,Action<string,string> keepKey,HttpClient? test=null)
{
    static readonly Uri Origin=new("http://127.0.0.1:23119/api/");
    static readonly HttpClient Local=new(new SocketsHttpHandler{
        UseProxy=false,UseCookies=false,AllowAutoRedirect=false,ConnectTimeout=TimeSpan.FromSeconds(3),
        AutomaticDecompression=DecompressionMethods.All
    }){Timeout=Timeout.InfiniteTimeSpan};
    readonly HttpClient http=test??Local;
    string server="";
    internal string Server=>server;
    internal const string Library="users/0/";
    internal static bool ValidKey(string key)=>Regex.IsMatch(key,@"^[23456789ABCDEFGHIJKLMNPQRSTUVWXYZ]{8}\z");

    internal async Task Connect(CancellationToken ct)
    {
        server="";
        using var response=await Send(HttpMethod.Get,"",null,null,ct);
        server=Header(response,"Zotero-Server-ID");
        if(!Regex.IsMatch(server,@"^[A-Za-z0-9_-]{5,80}\z")||Header(response,"Zotero-API-Version")!="3")
            throw new InvalidOperationException("请使用 Zotero 10 或更高版本，并在高级设置中允许本机应用通信。");
    }
    static string Header(HttpResponseMessage response,string key)=>response.Headers.TryGetValues(key,out var values)?values.FirstOrDefault()??"":"";
    static InvalidOperationException Failure(int status)=>new(status switch{
        401=>"Zotero 的本机授权已失效。请重新确认后再试。",
        403=>"Zotero 未允许本次访问。请检查高级设置中的本地访问权限。",
        404=>"Zotero 中未找到指定资源或附件。请重新检查。",
        409 or 412 or 428=>"两次操作间 Zotero 库有变化，请重新检查后再收录。",
        429=>"Zotero 请求授权次数较多，请稍后再试。",
        _=>"Zotero 本地接口未完成本次操作（HTTP "+status+"）。"
    });

    async Task<HttpResponseMessage> Send(HttpMethod method,string path,HttpContent? content,string? secret,
        CancellationToken ct,int? version=null,bool freshFile=false)
    {
        if(path.Contains(':')||path.StartsWith('/')||path.Contains("..")||path.Contains('\\'))
            throw new ArgumentException("Zotero 请求路径无效。");
        bool grant=path=="local/authorize";
        if(path.Length>0&&server.Length==0)throw new InvalidOperationException("请先连接 Zotero。");
        using var request=new HttpRequestMessage(method,new Uri(Origin,path)){Content=content};
        request.Headers.Add("Zotero-API-Version","3");
        if(server.Length>0)request.Headers.Add("Zotero-Server-ID",server);
        if(secret!=null)request.Headers.Add("Zotero-API-Key",secret);
        if(version.HasValue)request.Headers.Add("If-Unmodified-Since-Version",version.Value.ToString());
        if(freshFile)request.Headers.TryAddWithoutValidation("If-None-Match","*");
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(grant?120:content is StreamContent?180:path==""?5:40));
        try{
            var response=await http.SendAsync(request,HttpCompletionOption.ResponseContentRead,timeout.Token);
            if(!response.IsSuccessStatusCode){
                int status=(int)response.StatusCode;
                response.Dispose();
                if(status==401&&secret!=null)keepKey(server,"");
                throw Failure(status);
            }
            if(path.Length>0 && Header(response,"Zotero-Server-ID")!=server){
                response.Dispose();throw Failure(412);
            }
            return response;
        }catch(OperationCanceledException) when(!ct.IsCancellationRequested){throw new TimeoutException("等待 Zotero 超时，请检查窗口或授权提示。");}
        catch(HttpRequestException){throw new InvalidOperationException("未连接到 Zotero。请打开桌面端，在设置 → 高级里允许本机应用与 Zotero 通信。");}
    }

    internal async Task<JsonElement> Get(string path,CancellationToken ct)
    {
        using var response=await Send(HttpMethod.Get,Library+path,null,null,ct);
        var data=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        if(data.ValueKind==JsonValueKind.Array&&int.TryParse(Header(response,"Total-Results"),out int total)&&total>data.GetArrayLength())
            throw new InvalidOperationException("Zotero 返回了部分结果，为避免漏查暂未执行写入。");
        return data;
    }
    internal async Task<string> LocalPath(string key,CancellationToken ct)
    {
        if(!ValidKey(key))throw new ArgumentException("附件编号无效。");
        using var response=await Send(HttpMethod.Get,Library+"items/"+key+"/file/view/url",null,null,ct);
        var raw=(await response.Content.ReadAsStringAsync(ct)).Trim().Trim('"');
        if(!Uri.TryCreate(raw,UriKind.Absolute,out var uri)||!uri.IsFile||uri.IsUnc||uri.Host.Length!=0||
            !uri.LocalPath.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)||
            !Path.IsPathFullyQualified(uri.LocalPath)||!File.Exists(uri.LocalPath)||
            File.GetAttributes(uri.LocalPath).HasFlag(FileAttributes.ReparsePoint))
            throw new InvalidOperationException("Zotero 未提供本机 PDF，已保留书目。");
        return uri.LocalPath;
    }
    async Task<string> Authorize(CancellationToken ct)
    {
        string stored=readKey(server);
        if(stored.Length==32)return stored;
        using var response=await Send(HttpMethod.Post,"local/authorize",JsonContent.Create(new{appName="研光 PaperLume"}),null,ct);
        var data=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        var value=data.GetProperty("key").GetString()??"";
        if(!Regex.IsMatch(value,@"^[\x21-\x7e]{32}\z"))throw Failure(401);
        if(data.TryGetProperty("remember",out var remember)&&remember.ValueKind==JsonValueKind.True)
            keepKey(server,value);
        return value;
    }

    internal async Task<string> Create(string path,object entry,CancellationToken ct,int? version=null)
    {
        var token=await Authorize(ct);
        using var response=await Send(HttpMethod.Post,Library+path,JsonContent.Create(new[]{entry}),token,ct,version);
        var data=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        if(data.TryGetProperty("successful",out var saved)&&saved.TryGetProperty("0",out var row)&&
            row.TryGetProperty("key",out var field)&&field.GetString() is string key&&ValidKey(key))return key;
        throw new InvalidOperationException("Zotero 未接受条目，请核对元数据和分类后重新检查。");
    }
    internal async Task AddMembership(ExchangePaper paper,string group,CancellationToken ct)
    {
        if(!ValidKey(paper.Id)||!ValidKey(group)||paper.Version<0)throw new ArgumentException("分类或条目无效。");
        if(paper.Groups.Contains(group))return;
        using var response=await Send(HttpMethod.Patch,Library+"items/"+paper.Id,
            JsonContent.Create(new{collections=paper.Groups.Append(group).ToArray()}),await Authorize(ct),ct,paper.Version);
    }

    internal static string UploadPath(string url,string key)
    {
        if(!Regex.IsMatch(key,@"^[a-zA-Z0-9_-]{6,160}\z") || !Uri.TryCreate(url,UriKind.Absolute,out var uri)||
            uri.Scheme!="http" || uri.Host is not ("localhost" or "127.0.0.1") || uri.Port!=23119 ||
            uri.UserInfo.Length>0 || uri.Query.Length>0 || uri.Fragment.Length>0 ||
            uri.AbsolutePath!="/api/local/uploads/"+key)
            throw new InvalidOperationException("上传地址与 Zotero 本机接口不符，已停止传输。");
        return "local/uploads/"+key;
    }

    internal async Task Upload(string item,string path,string filename,CancellationToken ct)
    {
        if(!ValidKey(item))throw new ArgumentException("附件编号无效。");
        await using var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,65536,FileOptions.Asynchronous|FileOptions.SequentialScan);
        // Required by Zotero's file-transfer protocol, only for byte identity.
        var md5=Convert.ToHexString(await MD5.HashDataAsync(file,ct)).ToLowerInvariant();
        var mtime=new DateTimeOffset(File.GetLastWriteTimeUtc(path)).ToUnixTimeMilliseconds();
        string route=Library+"items/"+item+"/file";
        using var initial=await Send(HttpMethod.Post,route,new FormUrlEncodedContent(new Dictionary<string,string>{
            ["md5"]=md5,["filesize"]=file.Length.ToString(),["mtime"]=mtime.ToString(),["filename"]=filename,["params"]="1"
        }),await Authorize(ct),ct,freshFile:true);
        var instruction=await initial.Content.ReadFromJsonAsync<JsonElement>(ct);
        if(instruction.TryGetProperty("exists",out var exists)&&exists.ValueKind==JsonValueKind.Number&&exists.GetInt32()==1)return;
        var key=instruction.GetProperty("uploadKey").GetString()??"";
        var upload=UploadPath(instruction.GetProperty("url").GetString()??"",key);
        if(instruction.GetProperty("prefix").GetString()!=""||instruction.GetProperty("suffix").GetString()!="")
            throw new InvalidOperationException("附件传输协议不兼容，已停止。");
        file.Position=0;
        using var body=new StreamContent(file);
        body.Headers.ContentType=new("application/pdf");
        using var sent=await Send(HttpMethod.Post,upload,body,null,ct);
        if((int)sent.StatusCode!=201)throw Failure((int)sent.StatusCode);
        using var final=await Send(HttpMethod.Post,route,new FormUrlEncodedContent(new Dictionary<string,string>{["upload"]=key}),
            await Authorize(ct),ct,freshFile:true);
        if((int)final.StatusCode!=204)throw Failure((int)final.StatusCode);
    }
}
