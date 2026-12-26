using System.Security.Cryptography;
using System.Text;
namespace PaperLume;

/// <summary>Only the desktop process handles a credential. The web UI can ask for
/// a status or a native prompt, but there is no message for reading or writing a key.</summary>
internal sealed class LocalKey
{
    readonly string path;
    string ReferencePath => Path.Combine(Path.GetDirectoryName(path)!, "source.dpapi");
    volatile string session="";
    static readonly byte[] Entropy=Encoding.UTF8.GetBytes("PaperLume/OpenAI/v1");
    public LocalKey(string root) => path = Path.Combine(root, "private", "openai.dpapi");
    public string Value()
    {
        var env = Program.ReadKey();
        if (env.Length>0) return env;
        if (session.Length>0) return session;
        var local = FromDisk();
        return local.Length>0 ? local : FromFile();
    }
    public string Source() => Program.ReadKey().Length>0?"environment":session.Length>0?"session":FromDisk().Length>0?"local":FromFile().Length>0?"file":"none";

    // Protect only a user-chosen path. The only plaintext credential remains in
    // the original user file. No directory enumeration or startup scan is used.
    internal void BindFile(string file)
    {
        var absolute=Path.GetFullPath(file);
        if(!Path.IsPathFullyQualified(absolute) || absolute.StartsWith(@"\\") ||
           !Path.GetExtension(absolute).Equals(".txt",StringComparison.OrdinalIgnoreCase) ||
           (File.GetAttributes(absolute)&FileAttributes.ReparsePoint)!=0)
            throw new ArgumentException("请选择普通本地 TXT 文件。");
        if(ReadToken(absolute).Length==0)
            throw new ArgumentException("文件中应只有一条 OpenAI API 密钥。");
        var reference=ProtectedData.Protect(Encoding.UTF8.GetBytes(absolute),Entropy,DataProtectionScope.CurrentUser);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp=ReferencePath+"."+Guid.NewGuid().ToString("N")+".part";
        File.WriteAllBytes(tmp,reference);
        File.Move(tmp,ReferencePath,true);
        session="";
    }
    static string ReadToken(string file)
    {
        if (!File.Exists(file) || new FileInfo(file).Length>8192 || (File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)return "";
        string token=File.ReadAllText(file,Encoding.UTF8).Trim();
        return System.Text.RegularExpressions.Regex.IsMatch(token,@"^sk-[a-zA-Z0-9_-]{20,}$")?token:"";
    }
    string FromFile()
    {
        try {
            if (!File.Exists(ReferencePath) || new FileInfo(ReferencePath).Length>16384)return "";
            string file=Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(ReferencePath),Entropy,DataProtectionScope.CurrentUser));
            return ReadToken(file);
        } catch(Exception ex) when (ex is IOException or CryptographicException or UnauthorizedAccessException or ArgumentException){return "";}
    }
    private string FromDisk()
    {
        try {
            if (!File.Exists(path) || new FileInfo(path).Length>16384) return "";
            byte[] clear=ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
            try {return Encoding.UTF8.GetString(clear);} finally {CryptographicOperations.ZeroMemory(clear);}
        }
        catch(Exception ex) when (ex is IOException or CryptographicException or UnauthorizedAccessException) {return "";}
    }
    internal void Use(string key, bool persist)
    {
        if(!persist){session=key;return;}
        var bytes=Encoding.UTF8.GetBytes(key);
        try {
            var sealedKey=ProtectedData.Protect(bytes, Entropy, DataProtectionScope.CurrentUser);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            string tmp=path+"."+Guid.NewGuid().ToString("N")+".part";
            File.WriteAllBytes(tmp,sealedKey);
            File.Move(tmp,path,true);
            session="";
        } finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    internal void Forget()
    {
        session="";
        if(File.Exists(path))File.Delete(path);
        if(File.Exists(ReferencePath))File.Delete(ReferencePath);
    }
    public bool Prompt(Form parent)
    {
        using var dlg=new Form {
            Text="PaperLume   ·   配置 OpenAI", FormBorderStyle=FormBorderStyle.FixedDialog,
            StartPosition=FormStartPosition.CenterParent, AutoScaleDimensions=new SizeF(96,96), AutoScaleMode=AutoScaleMode.Dpi,
            ClientSize=new Size(490,288), BackColor=Color.White, ShowInTaskbar=false, MinimizeBox=false, MaximizeBox=false,
            Font=new Font("Microsoft YaHei UI",9.4f), ForeColor=Color.FromArgb(32,55,49), Icon=parent.Icon
        };
        var title=new Label{Left=22,Top=20,Width=446,Height=31,Font=new Font(dlg.Font.FontFamily,13,FontStyle.Bold),Text="OpenAI API 密钥"};
        var msg=new Label{Left=23,Top=57,Width=444,Height=45,Text="在下方输入密钥。默认仅本次启动使用。\n密钥由 Windows 客户端处理，不进入网页、聊天或文献库备份。"};
        var input=new TextBox{Left=25,Top=110,Width=440,UseSystemPasswordChar=true,ShortcutsEnabled=true,MaxLength=2048,TabIndex=0};
        var save=new CheckBox{Left=23,Top=148,Width=445,Height=25,Text="记住密钥，使用当前 Windows 帐户加密保存在本机",TabIndex=1};
        var status=new Label{Left=22,Top=181,Width=445,Height=31,ForeColor=Color.FromArgb(88,111,103),Text=Source()=="environment"?"已配置环境变量，程序将优先使用环境变量。":"仅向 api.openai.com 发出翻译请求。"};
        var ok=new Button{Text="使用密钥",Left=362,Top=226,Width=103,Height=36,TabIndex=2,BackColor=Color.FromArgb(14,117,103),
            ForeColor=Color.White,FlatStyle=FlatStyle.Flat,UseVisualStyleBackColor=false};
        var cancel=new Button{Text="取消",Left=267,Top=226,Width=83,Height=36,DialogResult=DialogResult.Cancel,TabIndex=3};
        var remove=new Button{Text="清除本机密钥",Left=24,Top=226,Width=131,Height=36,Visible=File.Exists(path)||File.Exists(ReferencePath)||session.Length>0,TabIndex=4};
        ok.Click+=(_,_)=>{
            var raw=input.Text.Trim();
            if(raw.Length<16 || raw.Any(ch=>ch<'!'||ch>'~')){status.Text="密钥格式不正确，请检查粘贴内容。";return;}
            try{Use(raw,save.Checked);input.Clear();dlg.DialogResult=DialogResult.OK;}
            catch(Exception){status.Text="未能加密保存，请检查目录权限或改为仅本次使用。";}
        };
        remove.Click+=(_,_)=>{
            if(MessageBox.Show(dlg,"清除此程序保存的密钥、文件关联和本次输入？原始 TXT、系统环境变量和个人保险库都不会改动。","清除本机密钥",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            try{Forget();dlg.DialogResult=DialogResult.OK;}catch{status.Text="无法移除本机副本，请检查目录权限。";}
        };
        dlg.Controls.AddRange([title,msg,input,save,status,remove,cancel,ok]);
        dlg.AcceptButton=ok;dlg.CancelButton=cancel;
        dlg.Shown+=(_,_)=>input.Focus();
        return dlg.ShowDialog(parent)==DialogResult.OK;
    }
}
