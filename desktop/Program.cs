using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Security.Cryptography;

namespace PaperLume;

static class Program
{
    internal static readonly string RuntimeKey = Environment.GetEnvironmentVariable("OPENAI_API_KEY")?.Trim() ?? "";
    internal static string ReadKey()
    {
        if (RuntimeKey.Length > 0) return RuntimeKey;
        foreach (var scope in new[] {EnvironmentVariableTarget.User, EnvironmentVariableTarget.Machine})
        {
            var found = Environment.GetEnvironmentVariable("OPENAI_API_KEY", scope)?.Trim();
            if (!string.IsNullOrEmpty(found)) return found;
        }
        return "";
    }
    [STAThread]
    static void Main(string[] args)
    {
        _ = RuntimeKey.Length;
        Environment.SetEnvironmentVariable("OPENAI_API_KEY", null, EnvironmentVariableTarget.Process);
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"..","data"));
        if (File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag"))) root = Path.Combine(AppContext.BaseDirectory, "data");
#if DEBUG
        string profile = Environment.GetEnvironmentVariable("PAPERLUME_TEST_PROFILE") ?? "data";
        if (!Regex.IsMatch(profile,@"^[a-z0-9-]{1,24}$")) return;
        root = Path.Combine(AppContext.BaseDirectory, "test-" + profile);
#endif
        string name = @"Local\PaperLume-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root.ToLowerInvariant())))[..16];
        if(args is ["--desk-stream"]){
            Environment.ExitCode=DeskCommands.StreamCalls(root,name);
            return;
        }
        if(args is ["--desk-call"]){
            Environment.ExitCode=DeskCommands.Run(root,name);
            return;
        }
        ApplicationConfiguration.Initialize();
        using var mutex = new Mutex(true, name, out bool first);
        using var activate = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-focus");
        using var updated = new EventWaitHandle(false,EventResetMode.AutoReset,name+"-desk");
        var channel=name.Split('\\')[1]+"-open";
        if (!first) {
            activate.Set();
            if(args.Length>0&&!SingleInstance.Forward(channel,args).GetAwaiter().GetResult())
                MessageBox.Show("研光已在运行，但尚未接收文件。请在现有窗口打开，或关闭旧版后重试。","研光 PaperLume");
            return;
        }
        try {
            Directory.CreateDirectory(root);
            using var main = new ReaderWindow(root);
            using CancellationTokenSource listening=new();
            main.Shown += (_,_) => {
                main.ReceiveArguments(args);
                _=Task.Run(()=>SingleInstance.Listen(channel,newArgs=>{
                    try{main.BeginInvoke(()=>main.ReceiveArguments(newArgs));}catch(InvalidOperationException){}
                },listening.Token));
                var registration = ThreadPool.RegisterWaitForSingleObject(activate, (_,_) => {
                    try {
                        main.BeginInvoke(()=> {
                            if (main.IsDisposed) return;
                            if (main.WindowState == FormWindowState.Minimized) main.WindowState = FormWindowState.Normal;
                            main.Activate();
                        });
                    } catch (InvalidOperationException) {}
                }, null, Timeout.Infinite, false);
                var changes=ThreadPool.RegisterWaitForSingleObject(updated,(_,_)=>{
                    try{main.BeginInvoke(main.WorkspaceChanged);}catch(InvalidOperationException){}
                },null,Timeout.Infinite,false);
                main.FormClosed += (_,_)=>{registration.Unregister(null);changes.Unregister(null);};
            };
            Application.Run(main);
            listening.Cancel();
        } catch(Exception ex) {
            MessageBox.Show("无法打开本地文献库。请确认程序目录可写，并检查 WebView2 运行时。\n" + ex.GetType().Name,"PaperLume");
        }
    }
}

internal sealed partial class ReaderWindow : Form
{
    const string Host = "paperlume.invalid";
    const string Origin = "https://" + Host;
    readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(10,11,13), AllowExternalDrop=true };
    readonly Task<LibraryStore> opening;
    LibraryStore db = null!;
    Translation translator = null!;
    ZoteroBridge zotero = null!;
    readonly SemaphoreSlim writes = new(1,1);
    TaskCompletionSource<bool> drained = new(TaskCreationOptions.RunContinuationsAsynchronously);
    readonly OpeningScreen welcome = new(){Dock=DockStyle.Fill};
    bool loaded, closing, accepted;
#if DEBUG
    readonly Stopwatch startup = Stopwatch.StartNew();
    long shownAt, environmentAt, webviewAt, libraryAt, navigateAt, domAt;
#endif
    readonly LocalKey keyStore;
    readonly RepositoryReader repository;
    readonly PublicCode paperCode;
    readonly Conference proceedings;
    readonly LocalTex typesetter;
    readonly string root;
    readonly CancellationTokenSource stopping = new();
    readonly ConcurrentDictionary<string,CancellationTokenSource> jobs = new();
    readonly SemaphoreSlim importLock = new(1);
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) {MaxDepth=48};
    int indexing, pending;
    bool closed;

#if DEBUG
    readonly bool testWindow = Environment.GetEnvironmentVariable("PAPERLUME_TEST_HIDDEN") == "1";
    protected override bool ShowWithoutActivation => testWindow;
#endif

    internal ReaderWindow(string root)
    {
        this.root = root;
#if DEBUG
        if (testWindow) { ShowInTaskbar = false; Opacity = 0; }
#endif
        opening = Task.Run(()=>new LibraryStore(root));
        keyStore = new LocalKey(root);
        staged = PrepareFirstView();
        repository = new RepositoryReader(root);
        paperCode = new PublicCode(root);
        proceedings = new Conference(root);
        typesetter = new LocalTex(root);
        Text = "研光 PaperLume · 论文与写作";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = view.DefaultBackgroundColor;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        float scale = DeviceDpi/96f;
        MinimumSize = new Size(Math.Min(screen.Width,(int)(920*scale)), Math.Min(screen.Height,(int)(600*scale)));
        Size = new Size(Math.Min((int)(1440*scale), (int)(screen.Width*.93)), Math.Min((int)(940*scale),(int)(screen.Height*.93)));
        Controls.Add(view);
        Controls.Add(welcome);
        welcome.BringToFront();
        welcome.StartDrag+=BeginCaptionMove;
        welcome.RequestClose+=Close;
        welcome.RequestMinimize+=()=>WindowState=FormWindowState.Minimized;
        Shown += Initialize;
        FormClosing += Finish;
        FormClosed += (_,_)=>{ typesetter.Dispose(); if (opening.IsCompletedSuccessfully) opening.Result.Dispose(); };
        Resize += (_,_) => Send(new {evt="window", maximized = WindowState == FormWindowState.Maximized});
    }

    async void Finish(object? sender, FormClosingEventArgs args)
    {
        if (accepted || !loaded || args.CloseReason != CloseReason.UserClosing) {
            closed = true;
            stopping.Cancel();
            return;
        }
        args.Cancel = true;
        if (closing) return;
        closing = true;
        try {
            Send(new {evt="closing"});
            if(!await drained.Task.WaitAsync(TimeSpan.FromSeconds(5))) {
                drained=new(TaskCreationOptions.RunContinuationsAsynchronously);
                closing=false;
                return;
            }
        } catch (TimeoutException) {
            // A renderer that has already gone away cannot send the acknowledgement.
        } catch (InvalidOperationException) {}
        if (closed || IsDisposed) return;
        await writes.WaitAsync();
        writes.Release();
        accepted = true;
        if (!IsDisposed) Close();
    }

    [DllImport("user32.dll")]
    static extern bool ReleaseCapture();
    [DllImport("user32.dll", EntryPoint="PostMessageW")]
    static extern bool PostWindowMessage(nint window, uint message, nuint param, nint location);

    void BeginCaptionMove()
    {
        // Accept only an actual held press over this foreground window.
        // Use the OS cursor position, never coordinates supplied by a document.
        var point = Cursor.Position;
        if (ActiveForm!=this || (MouseButtons & MouseButtons.Left)==0 || !Bounds.Contains(point)) return;
        const uint WM_NCLBUTTONDOWN = 0x00A1;
        const nuint HTCAPTION = 2;
        ReleaseCapture();
        PostWindowMessage(Handle, WM_NCLBUTTONDOWN, HTCAPTION, (point.X & 0xffff) | (point.Y << 16));
    }

    protected override void WndProc(ref Message m)
    {
        // Preserve the native Windows resize frame, snap and shadows while extending the client area over the caption.
        if (m.Msg == 0x83 && m.WParam != 0 && m.LParam != 0) {
            var oldTop = Marshal.ReadInt32(m.LParam, 4);
            base.WndProc(ref m);

            Marshal.WriteInt32(m.LParam, 4, oldTop + (WindowState == FormWindowState.Maximized ? (int)Math.Round(DeviceDpi / 12.0) : 1));
            m.Result = 0;
            return;
        }
        base.WndProc(ref m);
    }

    async void Initialize(object? sender, EventArgs e)
    {
        try {
#if DEBUG
            shownAt = startup.ElapsedMilliseconds;
#endif
            if(staged is not null)_=ShowProject(staged);
            var options = new CoreWebView2EnvironmentOptions();
#if DEBUG
            if (Environment.GetEnvironmentVariable("PAPERLUME_TEST_PORT") is string port && int.TryParse(port,out var p) && p>1024 && p<65536)
                options.AdditionalBrowserArguments = $"--remote-debugging-port={p} --remote-debugging-address=127.0.0.1";
#endif
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root,"webview"), options);
            if (closed) return;
#if DEBUG
            environmentAt = startup.ElapsedMilliseconds;
#endif
            await view.EnsureCoreWebView2Async(env);
#if DEBUG
            webviewAt = startup.ElapsedMilliseconds;
#endif
            db = await opening;
            _=Task.Run(()=>DeskCommands.Listen(root,db,()=>{
                try{BeginInvoke(WorkspaceChanged);}catch(InvalidOperationException){}
            },link=>{
                if(closed||closing||IsDisposed)throw new InvalidOperationException("研光正在关闭，请稍后再打开。");
                BeginInvoke(()=>{
                    if(closed||closing||IsDisposed)return;
                    ReceiveArguments([link]);
#if DEBUG
                    if(testWindow)return;
#endif
                    if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
                    Activate();
                });
            },stopping.Token));
#if DEBUG
            libraryAt = startup.ElapsedMilliseconds;
#endif
            if (closed) return;
            translator = new Translation(db.GetTranslation, db.PutTranslation, keyStore.Value);
            var zk=new ZoteroCredentials(root);
            zotero=new ZoteroBridge(db,new ZoteroTransport(zk.Read,zk.Keep));
            var core = view.CoreWebView2;
            ManageInactiveWindow(core);
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsPinchZoomEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            // Rebuilding draggable regions while the layout changes can stall
            // WebView messages on Windows. Start native moves on demand instead.
            core.Settings.IsNonClientRegionSupportEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.SetVirtualHostNameToFolderMapping(Host,Path.Combine(AppContext.BaseDirectory,"web"),CoreWebView2HostResourceAccessKind.Deny);
            // Serve managed documents and raster figures separately from private state.
            core.SetVirtualHostNameToFolderMapping("papers.paperlume.invalid",Path.Combine(root,"papers"),CoreWebView2HostResourceAccessKind.Allow);
            core.SetVirtualHostNameToFolderMapping("figures.paperlume.invalid",Figures.Folder(root),CoreWebView2HostResourceAccessKind.DenyCors);
            core.SetVirtualHostNameToFolderMapping("proof.paperlume.invalid",typesetter.Prepare(),CoreWebView2HostResourceAccessKind.Allow);
            core.NavigationStarting += (_,args) => args.Cancel = args.Uri != Origin + "/index.html";
            core.NewWindowRequested += (_,args) => args.Handled = true;
            core.PermissionRequested += (_,args) => args.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_,args) => args.Cancel = true;
            core.WebMessageReceived += Receive;
#if DEBUG
            core.DOMContentLoaded += (_,_)=>domAt = startup.ElapsedMilliseconds;
            navigateAt = startup.ElapsedMilliseconds;
#endif
            core.Navigate(Origin + "/index.html");
            StartIndex();
        } catch(Exception ex) {
            if (!closed) { MessageBox.Show(this, "请检查 Microsoft Edge WebView2 运行时。\n"+ex.GetType().Name,"PaperLume"); Close(); }
        }
    }

    void Send(object message)
    {
        if (closed || IsDisposed || !IsHandleCreated) return;
        var json = JsonSerializer.Serialize(message,Json);
        void Post() { if (!closed) view.CoreWebView2?.PostWebMessageAsJson(json); }
        try { if (InvokeRequired) BeginInvoke(Post); else Post(); } catch (InvalidOperationException) {}
    }

    internal void WorkspaceChanged()
    {
        if(closed)return;
        if(!loaded){refreshOnReady=true;return;}
        Send(new {evt="workspaceChanged"});
        StartIndex();
    }
    void StartIndex()
    {
        Interlocked.Exchange(ref pending,1);
        if (Interlocked.CompareExchange(ref indexing,1,0)!=0) return;
        _ = Task.Run(() => {
            try {
                while (Interlocked.Exchange(ref pending,0)!=0 && !stopping.IsCancellationRequested)
                    db.IndexPending(stopping.Token, id => Send(new {evt="indexed", id}));
            } catch (OperationCanceledException) {}
            catch (Exception) { Send(new {evt="notice",message="部分论文的正文索引未完成。可在设置里查看状态。"}); }
            finally {
                Interlocked.Exchange(ref indexing,0);
                if (Volatile.Read(ref pending)!=0 && !stopping.IsCancellationRequested) StartIndex();
            }
        });
    }

    async void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Origin + "/index.html" || closed) return;
        string id = "";
        try {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var req = doc.RootElement;
            id = req.GetProperty("id").GetString()!;
            string op = req.GetProperty("op").GetString()!;
            var args = req.GetProperty("args").Clone();
            var files = e.AdditionalObjects?.OfType<CoreWebView2File>().Select(f=>f.Path).ToArray() ?? [];
            // Leave the WebView event before opening any modal native dialog.
            await Task.Yield();
            if (closed) return;
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(stopping.Token);
            if (!jobs.TryAdd(id,cts)) return;
            try {
                if(op=="opening"){await OpenFrame(id);return;}
                var result = await Dispatch(op,args,id,files,cts.Token);
                Send(new {id,result});
            } finally { jobs.TryRemove(id, out _); }
        }
        catch(OperationCanceledException) { Send(new {id,error="已停止"}); }
        catch(Exception ex) {
            string error = ex switch {
                UnauthorizedAccessException => "没有文件访问权限，请检查位置。",
                IOException => "无法读写文件，请检查文件是否被占用，以及磁盘剩余空间。",
                ArgumentException or InvalidOperationException or TimeoutException or InvalidDataException => ex.Message,
                _ => "操作未完成，请检查输入或重试。"
            };
            Send(new {id,error});
        }
    }

    async Task<object?> Dispatch(string op, JsonElement a, string id, string[] files, CancellationToken ct)
    {
        switch (op)
        {
            case "window":
                switch (Str(a,"action")) {
                    case "move": BeginCaptionMove(); break;
                    case "min": WindowState=FormWindowState.Minimized; break;
                    case "max": WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized; break;
                    case "close": Close(); break;
                }
                return true;
            case "ready":
                if (!loaded) ShowWorkspace();
#if DEBUG
                return new {shownAt,environmentAt,webviewAt,libraryAt,navigateAt,domAt,sceneAt,openingAt,readyAt=startup.ElapsedMilliseconds};
#else
                return true;
#endif
            case "finishClose":
                if (closing) drained.TrySetResult(!a.TryGetProperty("veto",out var veto)||veto.ValueKind!=JsonValueKind.True);
                return true;
            case "promptKey": return keyStore.Prompt(this);
            case "bindFile":
                using (var ask = new OpenFileDialog {Title="选择只含 OpenAI API 密钥的本机 TXT",Filter="纯文本|*.txt"}) {
                    if(ask.ShowDialog(this)!=DialogResult.OK)return false;
                    keyStore.BindFile(ask.FileName);
                }
                return true;
            case "pickResource":{
                using var ask=new OpenFileDialog{Title="将已核对的补充资料复制到本机",Filter="PDF 文档|*.pdf",Multiselect=false};
                if(ask.ShowDialog(this)!=DialogResult.OK)return null;
                var supplementPath=ask.FileName;
                return await Task.Run(()=>db.PickedResource(a,supplementPath),ct);
            }
            case "mayStage":
                return await Task.Run(()=>{
                    var path=db.PdfPath(Str(a,"paperId"));
                    return path!=null&&new FileInfo(path).Length is >0 and <=16*1024*1024;
                },ct);
            case "info":
                var source=await Task.Run(keyStore.Source,ct);
                return new { root, keyAvailable = source!="none", keySource = source, maximized = WindowState == FormWindowState.Maximized, version = Application.ProductVersion.Split('+')[0] };
            case "connectorStatus":
                var marker=Path.Combine(root,"private","codex-ready");
                var adapter=Path.Combine(AppContext.BaseDirectory,"connector","paperlume.mjs");
                return new{last=File.Exists(marker)?File.GetLastWriteTimeUtc(marker).ToString("O"):"",
                    listening=File.Exists(Path.Combine(root,"private","local-pipe")),installed=File.Exists(adapter),adapter,
                    inbox=db.Inbox};
            case "handoffPrompt":return await Task.Run(()=>db.HandoffPrompt(a),ct);
            case "prefillHandoff": case "prefillCodex":{
                var codexLink=await Task.Run(()=>op=="prefillHandoff"?
                    "codex://threads/new?prompt="+Uri.EscapeDataString(db.HandoffPrompt(a)):db.CodexDraftLink(a),ct);
#if DEBUG
                if(testWindow)return codexLink;
#endif
                try{
                    Process.Start(new ProcessStartInfo(codexLink){UseShellExecute=true});
                    return true;
                }catch(System.ComponentModel.Win32Exception){
                    throw new InvalidOperationException(op=="prefillHandoff"?"请复制交接指令，在 Codex 中粘贴。":"任务已保存。请从记录选项复制指令并粘贴到 Codex。");
                }
            }
            case "toCodex":
                try{
                    Process.Start(new ProcessStartInfo("codex://"){UseShellExecute=true});
                    return true;
                }catch(System.ComponentModel.Win32Exception){throw new InvalidOperationException("已复制任务。请打开 Codex，并在目标会话粘贴。");}
            case "folder":
                Process.Start(new ProcessStartInfo(root) {UseShellExecute=true}); return true;
            case "link":
                if (Uri.TryCreate(Str(a,"url"), UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http" && uri.UserInfo.Length==0 &&
                    MessageBox.Show(this,"要在浏览器中打开以下地址吗？\n"+uri.AbsoluteUri,"外部链接",MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes)
                    Process.Start(new ProcessStartInfo(uri.AbsoluteUri) {UseShellExecute=true});
                return true;
            case "copy":
                Clipboard.SetText(Str(a,"text")); return true;
            case "cancel":
                if (jobs.TryGetValue(Str(a,"job"),out var item)) item.Cancel();
                return true;
            case "zoteroReview": case "zoteroInspect": case "zoteroApply":
                try{
                    return await Task.Run(()=>zotero.Run(op,a,(done,total)=>Send(new {evt="zoteroProgress",job=id,done,total}),ct),ct);
                }finally{if(op=="zoteroApply")StartIndex();}
            case "zoteroOpen":
                var itemKey=Str(a,"key");
                if(itemKey.Length>0&&!ZoteroTransport.ValidKey(itemKey))throw new ArgumentException("无效的 Zotero 条目。");
                try{
                    Process.Start(new ProcessStartInfo("zotero://select/library"+(itemKey.Length==0?"":"/items/"+itemKey)){UseShellExecute=true});
                    return true;
                }catch(System.ComponentModel.Win32Exception){throw new InvalidOperationException("请先安装 Zotero 桌面版。");}
            case "localExamples": return await Task.Run(()=>db.LocalExamples(Str(a,"section"),Str(a,"query"),ct),ct);
            case "conferenceSearch": return await Task.Run(()=>proceedings.Search(Str(a,"edition"),Str(a,"query"),Str(a,"section"),ct),ct);
            case "conferencePaper": return await Task.Run(()=>proceedings.Paper(Str(a,"key"),Str(a,"query"),Str(a,"section"),ct),ct);
            case "workspace":
                return await Task.Run(()=>db.Workspace(a,external:false),ct);
            case "projectBranches":
                return await Task.Run(()=>repository.Branches(db.WorkspaceProject(Str(a,"project")).Repo,ct),ct);
            case "projectRepository": case "projectTree":
                return await Task.Run(()=>DeskCommands.Repository(db,repository,a,op=="projectTree",ct),ct);
            case "projectChanges": case "projectFile":
                return await Task.Run(()=>DeskCommands.ProjectSnapshot(db,repository,a,op=="projectChanges",ct),ct);
            case "resourceTree": case "resourceFile":
                return await Task.Run(()=>paperCode.Open(db.ResourceCodeUrl(a),op=="resourceFile"?Str(a,"path"):null,ct),ct);
            case "sourcePreference": return await Task.Run(repository.PreferenceInfo,ct);
            case "sourceTree":
                string? local=null;
                if (Str(a,"mode")=="local") {
                    using FolderBrowserDialog ask=new() {Description="选择 Git 仓库根目录。仅查看已提交的版本。",UseDescriptionForTitle=true,ShowNewFolderButton=false};
                    if(ask.ShowDialog(this)!=DialogResult.OK)return null;
                    local=ask.SelectedPath;
                } else if(Str(a,"mode")=="saved")local="saved";
                return await Task.Run(()=>repository.Connect(Str(a,"repo"),Str(a,"branch"),local,ct),ct);
            case "sourceFile":
                return await Task.Run(()=>repository.Read(Str(a,"commit"),Str(a,"path"),ct),ct);
            case "discover":
                return await Task.Run(()=>db.Discover(Str(a,"paperId"),ct),ct);
            case "writing":
                var assistant=new WritingAssistant(keyStore.Value,db.FindAnswer,db.RememberAnswer);
                return await Task.Run(()=>assistant.Run(a,n=>Send(new {evt="writingProgress",job=id,count=n}),ct),ct);
            case "readingPage":
                return await Task.Run(()=>{
                    var identity=Translation.Prepare(a);
                    return db.ReadingPage(Str(a,"paperId"),a.GetProperty("page").GetInt32(),
                        identity.input,Str(a,"target").Trim(),identity.hash);
                },ct);
            case "cachedPage":
                return await Task.Run(()=>{
                    var identity=Translation.Prepare(a);
                    return db.CachedPage(Str(a,"paperId"),a.GetProperty("page").GetInt32(),identity.hash);
                },ct);
            case "translate":
                return await Task.Run(()=>translator.Run(a, part => Send(new {evt="delta",job=id,part}), ct,
                    key=>db.Remember(key,a,Translation.Effort(Str(a,"model"))),
                    ()=>Send(new {evt="connected",job=id})),ct);
            case "externalPdf": case "externalBib":
                if(!openingFiles.Remove(Str(a,"ticket"),out var path) ||
                   LaunchTarget.Parse(path)?.Kind!=(op=="externalPdf"?"pdf":"bib"))throw new InvalidOperationException("该文件已移动或打开请求已失效。");
                return await Files(op=="externalPdf"?"drop":"openBib",a,id,[path],ct);
            case "externalTex":
                if(!openingFiles.Remove(Str(a,"ticket"),out var texPath)||LaunchTarget.Parse(texPath)?.Kind!="tex")
                    throw new InvalidOperationException("该文件已移动或打开请求已失效。");
                return await LoadSource(texPath,".tex",ct);
            case "dropTex":
                if(files.Length!=1||LaunchTarget.Parse(files[0])?.Kind!="tex")throw new ArgumentException("请一次选择一个 .tex 文件。");
                return await LoadSource(files[0],".tex",ct);
            case "texInfo": return await Task.Run(()=>new{available=LocalTex.Engine()!=null},ct);
            case "texImagePart": return await ImagePart(a,ct);
            case "texFigure": return await ChooseFigure(files,ct);
            case "texOpen": return await OpenTex(ct);
            case "bibOpen": return await OpenTex(ct,true);
            case "texSave": return await SaveTex(a,ct);
            case "texCompile":
                return await Task.Run(()=>typesetter.Compile(Str(a,"body"),
                   pass=>Send(new{evt="texPass",job=id,pass}),ct,Str(a,"layout")=="double"),ct);
            case "exportManuscript": return await ExportManuscript(a,ct);
            case "importPdf": case "drop": case "importFolder": case "openBib": case "saveBib": case "addBatch": case "backup": case "sample":
                return await Files(op,a,id,files,ct);
            case "resumeDraft": case "drafts": case "draft": case "draftVersions": case "draftVersion": case "saveDraft": case "archiveDraft":
            case "library": case "update": case "addEntry": case "trash": case "restore": case "purge":
            case "collection": case "removeCollection": case "notes": case "saveNote": case "removeNote":
            case "translationHistory": case "translationPair": case "setting": case "getSetting": case "indexErrors": case "reindex": case "search": case "clearTranslations": case "stats":
                // Keep mutations in UI submission order, even on rapid page changes.
                bool write = op is "update" or "addEntry" or "trash" or "restore" or "purge" or
                    "collection" or "removeCollection" or "saveNote" or "removeNote" or
                    "setting" or "reindex" or "clearTranslations" or "saveDraft" or "archiveDraft";
                if (write) await writes.WaitAsync(ct);
                try {
                    var result = await Task.Run(()=>db.Handle(op,a),ct);
                    if(op=="restore" || op=="reindex") StartIndex();
                    return result;
                } finally { if (write) writes.Release(); }
            default: throw new ArgumentException("未知操作。");
        }
    }

    static string Str(JsonElement a, string key) => a.TryGetProperty(key,out var p) && p.ValueKind==JsonValueKind.String ? p.GetString()! : "";
}
