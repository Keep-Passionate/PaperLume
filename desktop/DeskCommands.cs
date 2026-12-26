using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text.Json;
using System.Text.Encodings.Web;

namespace PaperLume;

// An open desktop receives local requests on a user-only pipe. Cold calls
// work without a running GUI. No TCP endpoint, file watcher or polling.
internal static class DeskCommands
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) {
        MaxDepth=36,Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    static string Field(JsonElement a,string key) =>
        a.TryGetProperty(key,out var p)&&p.ValueKind==JsonValueKind.String?p.GetString()!.Trim():"";

    internal static async Task<object> Repository(LibraryStore db,RepositoryReader reader,
        JsonElement a,bool cached,CancellationToken ct)
    {
        bool other=a.TryGetProperty("reference",out var opt)&&opt.ValueKind==JsonValueKind.True;
        var p=db.WorkspaceProject(Field(a,"project"),other&&cached);
        string repo=cached||other?p.Repo:Field(a,"repo"), branch=cached?p.Branch:Field(a,"branch");
        if(!cached&&other&&(p.Head==""||p.Head!=Field(a,"basis")||branch==""||branch==p.Branch))
            throw new InvalidOperationException("请从当前仓库选择一个不同的分支。");
        if(cached&&(p.Head==""||p.Repo==""))throw new InvalidOperationException("此项目还没有连接 GitHub。");
        string prefix=(cached?p.Prefix:Field(a,"prefix")).TrimEnd('/');
        if(prefix!="")prefix+="/";
        var tree=await reader.Connect(repo,branch,null,ct,cached?p.Head:"",saveChoice:false);
        int n=tree.Paths.Count(path=>path.StartsWith(prefix,StringComparison.Ordinal));
        if(prefix!="" && n==0)throw new ArgumentException("清单中未找到该目录下的可读文件，原有连接未改变。");
        if(cached)return new{project=p,tree};
        if(other)return db.RememberReference(p,tree.Branch,prefix,tree.Commit,n,Field(a,"previous"));
        return db.RememberProjectRepository(p.Id,tree.Repo,tree.Branch,prefix,tree.Commit,n,p.Head);
    }

    internal static async Task<object> ProjectSnapshot(LibraryStore db,RepositoryReader reader,JsonElement a,bool diff,CancellationToken ct)
    {
        bool other=a.TryGetProperty("reference",out var opt)&&opt.ValueKind==JsonValueKind.True;
        var p=db.WorkspaceProject(Field(a,"project"),other);
        if(p.Repo==""||p.Head==""||Field(a,"head")!=p.Head||other&&Field(a,"basis")!=db.WorkspaceProject(p.Id).Head)
            throw new InvalidOperationException("项目连接已变更，请重新打开 GitHub 资料。");
        if(diff)return await reader.Compare(p.Repo,p.Branch,p.PreviousHead,p.Head,ct);
        var commit=Field(a,"commit");
        if(commit==""||(commit!=p.Head&&commit!=p.PreviousHead))
            throw new InvalidOperationException("请从项目当前或上一次同步中选择文件。");
        await reader.Connect(p.Repo,p.Branch,null,ct,commit,saveChoice:false);
        return await reader.Read(commit,Field(a,"path"),ct,p.Repo);
    }

    internal static int Run(string root,string name)
    {
        try{
            const int max=4*1024*1024;
            using var input=Console.OpenStandardInput();
            using var bytes=new MemoryStream();
            var buffer=new byte[16384];
            int n;
            while((n=input.Read(buffer))>0){
                if(n+bytes.Length>max)throw new ArgumentException("单次同步不能超过 4 MB。");
                bytes.Write(buffer,0,n);
            }
            var args=Parse(bytes.GetBuffer().AsMemory(0,(int)bytes.Length));
            var op=Field(args,"action");
            using var db=new LibraryStore(root,maintenance:false);
            object data=op switch {
                // Local setup actions. They are deliberately absent from the MCP tool list.
                "open" => Present(db,args,null),
                "project" or "shelf" => db.Workspace(args,external:false),
                "connect" => Repository(db,new RepositoryReader(root),args,false,CancellationToken.None).GetAwaiter().GetResult(),
                _ => db.Workspace(args,external:true)
            };
            if(op!="open"&&!LibraryStore.IsDeskRead(op))Signal(name);
            Output(new{ok=true,data});
            return 0;
        }catch(Exception ex){
            try{Output(Failure(ex));}catch(IOException){}
            return 2;
        }
    }
    static void Signal(string name){
        try{if(EventWaitHandle.TryOpenExisting(name+"-desk",out var changed))using(changed)changed.Set();}
        catch(UnauthorizedAccessException){}catch(WaitHandleCannotBeOpenedException){}
    }

    static object Present(LibraryStore db,JsonElement args,Action<string>? show){
        var link=db.OpenAddress(args);
        if(show!=null){
            show(link);
            return new{link,status="queued"};
        }
        // The only launchable executable is the desktop client installed beside
        // this worker. Opening it is an explicit MCP command, never a side effect
        // of reading, importing, attaching a document or writing a draft.
        var start=new System.Diagnostics.ProcessStartInfo {
            FileName=Path.Combine(AppContext.BaseDirectory,"PaperLume.exe"),
            WorkingDirectory=AppContext.BaseDirectory,UseShellExecute=false
        };
        start.ArgumentList.Add(link);
#if DEBUG
        start.Environment["PAPERLUME_TEST_HIDDEN"]="1";
#endif
        using var proc=System.Diagnostics.Process.Start(start)??throw new InvalidOperationException("无法启动研光。");
        return new{link,status="launching"};
    }

    static byte[] Respond(LibraryStore db,byte[] request,Action committed,Action<string>? show=null){
        object result;
        try{
            var args=Parse(request);
            var op=Field(args,"action");
            var response=op=="open"?Present(db,args,show):db.Workspace(args,external:true);
            if(op!="open"&&!LibraryStore.IsDeskRead(op))committed();
            result=new{ok=true,data=response};
        }catch(Exception ex){result=Failure(ex);}
        var payload=JsonSerializer.SerializeToUtf8Bytes(result,Json);
        return payload.Length<=8*1024*1024?payload:
            JsonSerializer.SerializeToUtf8Bytes(new{ok=false,error="结果太长，请用更小的 limit 或分段查询。"},Json);
    }

    // The connector creates this child only on demand when the GUI is closed.
    // Its private stdio pipes accept external tools only and close with the client.
    internal static int StreamCalls(string root,string name){
        try{
            using var input=Console.OpenStandardInput();
            using var output=Console.OpenStandardOutput();
            using var db=new LibraryStore(root,maintenance:false);
            var header=new byte[4];
            while(true){
                int n=input.Read(header);
                if(n==0)return 0;
                if(n<4)input.ReadExactly(header.AsSpan(n));
                int size=BinaryPrimitives.ReadInt32LittleEndian(header);
                if(size<2||size>4194304)return 2;
                var bytes=new byte[size];
                input.ReadExactly(bytes);
                var result=Respond(db,bytes,()=>Signal(name));
                BinaryPrimitives.WriteInt32LittleEndian(header,result.Length);
                output.Write(header);
                output.Write(result);
                output.Flush();
            }
        }catch(EndOfStreamException){return 0;}
        catch(Exception){return 2;}
    }

    static JsonElement Parse(ReadOnlyMemory<byte> packet)
    {
        using var doc=JsonDocument.Parse(packet,new JsonDocumentOptions{MaxDepth=24,AllowDuplicateProperties=false});
        var args=doc.RootElement;
        if(args.ValueKind!=JsonValueKind.Object)throw new ArgumentException("请提供请求对象。");
        return args.Clone();
    }
    static object Failure(Exception ex)
    {
            string message=ex switch {
                JsonException => "请检查 JSON 格式、编码和重复字段。",
                IOException or UnauthorizedAccessException => "无法读取或写入本地资料，请检查文件和目录权限。",
                ArgumentException or InvalidOperationException or InvalidDataException or TimeoutException =>
                   ex.Message.Length<=220&&!SensitiveText.Detected(ex.Message)?ex.Message:"请检查同步参数。",
                _ => "本地工作台没有完成操作，请检查研光版本、资料格式和文件状态。"
            };
            return new{ok=false,error=message};
    }
    // With the app open, reuse its warmed runtime. The pipe is scoped to
    // this Windows user. A different random name is used for every launch.
    internal static async Task Listen(string root,LibraryStore db,Action committed,Action<string> show,CancellationToken ct)
    {
        var dir=Directory.CreateDirectory(Path.Combine(root,"private")).FullName;
        var channel="PaperLume-Desk-"+Guid.NewGuid().ToString("N");
        var locator=Path.Combine(dir,"local-pipe");
        try{
            bool ready=false;
            while(!ct.IsCancellationRequested){
                try{
                    using var client=new NamedPipeServerStream(channel,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly);
                    if(!ready){File.WriteAllText(locator,channel);ready=true;}
                    await client.WaitForConnectionAsync(ct);
                    using var limit=CancellationTokenSource.CreateLinkedTokenSource(ct);
                    limit.CancelAfter(TimeSpan.FromSeconds(5));
                    byte[] header=new byte[4];
                    await client.ReadExactlyAsync(header,limit.Token);
                    int size=BinaryPrimitives.ReadInt32LittleEndian(header);
                    if(size<2||size>4194304)continue;
                    var data=new byte[size];
                    await client.ReadExactlyAsync(data,limit.Token);
                    limit.CancelAfter(Timeout.Infinite);
                    byte[] payload=Respond(db,data,committed,show);
                    BinaryPrimitives.WriteInt32LittleEndian(header,payload.Length);
                    limit.CancelAfter(TimeSpan.FromSeconds(10));
                    await client.WriteAsync(header,limit.Token);
                    await client.WriteAsync(payload,limit.Token);
                }catch(Exception ex)when(ex is OperationCanceledException or IOException or UnauthorizedAccessException){
                    if(ct.IsCancellationRequested || !ready)break;
                }
            }
        }finally{
            try{if(File.Exists(locator)&&File.ReadAllText(locator)==channel)File.Delete(locator);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    static void Output(object result)
    {
        using var stream=Console.OpenStandardOutput();
        JsonSerializer.Serialize(stream,result,Json);
        stream.Flush();
    }
}
