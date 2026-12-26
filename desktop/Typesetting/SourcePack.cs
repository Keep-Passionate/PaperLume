using System.IO.Compression;
using System.Text;

namespace PaperLume;

internal sealed partial class LocalTex
{
    internal static byte[] PackSource(string format,string body,string bib,string? root=null,bool columns=false)
    {
        if(format is not ("tex" or "bib" or "zip"))throw new ArgumentException("导出格式不支持。");
        if(body.Length>LocalTex.MaxLength||bib.Length>2_000_000||SensitiveText.Detected(body)||SensitiveText.Detected(bib))
            throw new ArgumentException("导出内容过长或包含疑似凭据。");
        if(format=="bib")return Encoding.UTF8.GetBytes(bib);
        var invalid=LocalTex.Validate(body);
        if(invalid.line>0)throw new ArgumentException($"排版稿第 {invalid.line} 行。{invalid.error}");
        var source=LocalTex.MakeDocument(body,columns);
        if(format=="tex")return Encoding.UTF8.GetBytes(source);
        using MemoryStream memory=new();
        using(var archive=new ZipArchive(memory,ZipArchiveMode.Create,true)){
            void Add(string name,string text){
                using var stream=archive.CreateEntry(name,CompressionLevel.Fastest).Open();
                stream.Write(Encoding.UTF8.GetBytes(text));
            }
            Add("main.tex",source);
            if(bib.Trim().Length>0)Add("references.bib",bib);
            if(body.Contains(@"\includegraphics",StringComparison.Ordinal)){
                if(root==null)throw new ArgumentException("打包插图需要本机书库。");
                foreach(var entry in Figures.Used(root,body)){
                    using var file=archive.CreateEntry("figures/"+entry.name,CompressionLevel.NoCompression).Open();
                    file.Write(entry.bytes);
                }
            }
            Add("README.md","""
                # PaperLume 本地排版稿

                请用 XeLaTeX 排版 main.tex。带引用的稿件需要运行两遍。模板使用 xeCJK 和 Windows 自带的中英文字体。
                正文末尾已包含引用列表。若同时导出了 references.bib，可将其中的条目导入文献管理工具。
                如有插图请保留 figures 文件夹。源码包只包含所选稿件、文中插图和对应题录。批注、修改历史和未采用的资料仍在研光本机库。
                """);
        }
        return memory.ToArray();
    }
}
