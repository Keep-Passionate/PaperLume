using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace PaperLume;

/// <summary>Immutable PNGs produced by the desktop picker. A draft can only
/// reference a managed image by its digest, never choose an input path.</summary>
internal static class Figures
{
    internal const int MaxBytes=16*1024*1024;
    internal const int MaxPixels=20_000_000;
    static readonly Regex Name=new(@"\A[a-f0-9]{64}\.png\z",RegexOptions.CultureInvariant);
    static readonly Regex Line=new(@"\A[ \t]*\\includegraphics\[width=(?:0\.[1-9][0-9]?|1(?:\.0{1,2})?)\\linewidth\]\{figures/([0-9a-f]{64}\.png)\}[ \t]*\z",RegexOptions.CultureInvariant);
    internal static string Folder(string root)
    {
        var dir=Directory.CreateDirectory(Path.Combine(root,"figures"));
        if((dir.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("插图需要使用普通磁盘目录。");
        return dir.FullName;
    }
    internal static string? Reference(string line)
    {
        var m=Line.Match(line);
        return m.Success?m.Groups[1].Value:null;
    }
    static string Digest(byte[] png)=>Convert.ToHexStringLower(SHA256.HashData(png))+".png";
    static bool Valid(byte[] png)=>png.Length is >32 and <=MaxBytes&&
        png.AsSpan(0,8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10});
    internal static string Store(string root,byte[] png)
    {
        if(!Valid(png))throw new ArgumentException("插图转为 PNG 后需小于 16 MB。请选用尺寸较小的原图。");
        string name=Digest(png),dir=Folder(root);
        var target=Path.Combine(dir,name);
        if(File.Exists(target)){Read(root,name);return name;}
        string temp=Path.Combine(dir,Guid.NewGuid().ToString("N")+".part");
        try{
            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))output.Write(png);
            try{File.Move(temp,target);}
            catch(IOException)when(File.Exists(target)){Read(root,name);}
            return name;
        }finally{File.Delete(temp);}
    }
    internal static byte[] Read(string root,string name)
    {
        if(!Name.IsMatch(name))throw new ArgumentException("插图编号格式不正确。");
        var f=new FileInfo(Path.Combine(Folder(root),name));
        if(!f.Exists||(f.Attributes&FileAttributes.ReparsePoint)!=0||f.Length is <=32 or >MaxBytes)
            throw new ArgumentException("此插图无法读取，请从本机重新插入。");
        byte[] data=File.ReadAllBytes(f.FullName);
        if(!Valid(data)||Digest(data)!=name)throw new ArgumentException("本机插图已改变，请重新插入。");
        return data;
    }
    internal static IEnumerable<(string name,byte[] bytes)> All(string root)
    {
        if(!Directory.Exists(Path.Combine(root,"figures")))yield break;
        foreach(var path in Directory.EnumerateFiles(Folder(root),"*.png",SearchOption.TopDirectoryOnly)){
            string name=Path.GetFileName(path);
            if(Name.IsMatch(name))yield return(name,Read(root,name));
        }
    }
    internal static IEnumerable<(int line,string name,byte[] bytes)> Used(string root,string body)
    {
        HashSet<string> seen=new(StringComparer.Ordinal);
        int size=0,line=0;
        foreach(var s in body.ReplaceLineEndings("\n").Split('\n')){
            line++;
            if(!s.Contains(@"\includegraphics",StringComparison.Ordinal)||Reference(s) is not {} name||!seen.Add(name))continue;
            if(seen.Count>40)throw new FigureError(line,"本机排版一次最多使用 40 张不同的插图。");
            byte[] file;
            try{file=Read(root,name);}
            catch(Exception e)when(e is IOException or UnauthorizedAccessException or ArgumentException){
                throw new FigureError(line,"此插图缺失或已修改。请在原位置重新插入图片。");
            }
            size+=file.Length;
            if(size>48*1024*1024)throw new FigureError(line,"排版稿内的插图总大小超过 48 MB，请缩小原图。");
            yield return(line,name,file);
        }
    }
    internal sealed class FigureError(int line,string message):ArgumentException(message)
    {
        public int Line{get;}=line;
    }
}
