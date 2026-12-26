using System.Text;
using System.Text.Json;

namespace PaperLume;

internal sealed partial class ReaderWindow
{
    async Task<object?> OpenTex(CancellationToken ct,bool bibliography=false)
    {
        var ext=bibliography?".bib":".tex";
        using OpenFileDialog choose=new(){Title=bibliography?"附加 BibTeX 题录":"导入 LaTeX 源码为新稿",
            Filter=bibliography?"BibTeX 文件|*.bib":"LaTeX 源文件|*.tex"};
        if(choose.ShowDialog(this)!=DialogResult.OK)return null;
        return await LoadSource(choose.FileName,ext,ct);
    }

    static async Task<object> LoadSource(string path,string ext,CancellationToken ct)
    {
        if(!Path.GetExtension(path).Equals(ext,StringComparison.OrdinalIgnoreCase)||new FileInfo(path).Length>3_000_000)
            throw new ArgumentException($"请选择小于 3 MB 的 UTF-8 {ext} 文件。");
        string text;
        try{text=await File.ReadAllTextAsync(path,new UTF8Encoding(false,true),ct);}
        catch(DecoderFallbackException){throw new ArgumentException("请先将源文件保存为 UTF-8 编码。");}
        if(text.Length>LocalTex.MaxLength||text.Contains('\0')||SensitiveText.Detected(text))
            throw new ArgumentException("稿件过长、格式异常或包含疑似凭据。");
        return new{title=Path.GetFileNameWithoutExtension(path),text=text.ReplaceLineEndings("\n")};
    }

    async Task<bool> SaveTex(JsonElement args,CancellationToken ct)
    {
        var format=Str(args,"format");
        if(format is not ("tex" or "pdf" or "bib" or "zip"))throw new ArgumentException("请检查导出格式。");
        using SaveFileDialog save=new(){Title="保存本机排版结果",Filter=$"{format.ToUpperInvariant()} 文件|*.{format}",
            DefaultExt=format,FileName=$"PaperLume-{DateTime.Now:yyyyMMdd-HHmmss}.{format}",AddExtension=true,OverwritePrompt=true};
        if(save.ShowDialog(this)!=DialogResult.OK)return false;
        if(!Path.GetExtension(save.FileName).Equals("."+format,StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("请保留正确的文件扩展名。");
        string path=save.FileName;
        await Task.Run(async()=>{
            var bytes=format=="pdf"?typesetter.Bytes(Str(args,"token")):
                LocalTex.PackSource(format,Str(args,"body"),Str(args,"bib"),root,Str(args,"layout")=="double");
            await WriteBytes(path,bytes,ct);
        },ct);
        return true;
    }
}
