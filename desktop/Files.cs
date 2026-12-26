using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

internal sealed partial class ReaderWindow
{
    readonly Dictionary<string,string> bibliographyRoots = new();
    async Task<object?> Files(string op,JsonElement args,string job,string[] dropped,CancellationToken ct)
    {
        if (op == "openBib") {
            using OpenFileDialog pick = new() {Title="导入文献条目", Filter="文献文件|*.bib;*.bibtex;*.ris;*.json;*.rdf;*.xml;*.csljson"};
            if (dropped.Length==0 && pick.ShowDialog(this)!=DialogResult.OK) return null;
            string source=dropped.Length==1?dropped[0]:pick.FileName;
            if (new FileInfo(source).Length>64*1024*1024) throw new InvalidDataException("书目文件超过 64 MB，请分批导出后再导入。");
            string text = await File.ReadAllTextAsync(source, Encoding.UTF8,ct);
            string ticket = Guid.NewGuid().ToString("N");
            bibliographyRoots.Clear();
            bibliographyRoots.Add(ticket,Path.GetDirectoryName(source)!);
            return new { ticket, filename=Path.GetFileName(source), text };
        }
        if (op is "saveBib" or "backup") {
            string ext = op=="backup" ? "zip" : Str(args,"format");
            if (ext is not ("zip" or "bib" or "ris" or "json" or "md") || (op=="saveBib" && ext=="zip")) throw new ArgumentException("格式不支持。");
            using SaveFileDialog save = new() { Title = op=="backup"?"备份本地文献库":"导出文献", Filter=$"{ext.ToUpperInvariant()} 文件|*.{ext}",
                AddExtension=true, DefaultExt=ext, FileName=$"PaperLume-{DateTime.Now:yyyyMMdd-HHmmss}.{ext}",OverwritePrompt=true };
            if (save.ShowDialog(this)!=DialogResult.OK) return false;
            if (!Path.GetExtension(save.FileName).Equals("."+ext,StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("请保留正确的文件扩展名。");
            var target = save.FileName;
            if (ext=="zip") await Task.Run(()=>db.Backup(target,ct,overwrite:true),ct);
            else await Task.Run(()=>WriteExport(target,Str(args,"text"),ct),ct);
            return true;
        }

        var collection = Str(args,"collection");
        var attach = Str(args,"attachTo");
        var files = dropped;
        string? directory = null;
        string? bibRoot = null;
        if (op=="addBatch") {
            if (!bibliographyRoots.Remove(Str(args,"ticket"),out bibRoot))
                throw new InvalidOperationException("导入预览已过期，请重新选择文件。");
        }
        if (op=="importPdf") {
            using OpenFileDialog pick = new() {Title=attach.Length>0?"为条目添加 PDF":"导入 PDF 论文", Filter="PDF 论文|*.pdf",Multiselect=attach.Length==0};
            if (pick.ShowDialog(this)!=DialogResult.OK) return null;
            files=pick.FileNames;
        }
        if (op=="sample") files=[Path.Combine(AppContext.BaseDirectory,"web","sample.pdf")];
        if (op=="importFolder") {
            using FolderBrowserDialog pick = new() {Description="选择论文文件夹（包含子文件夹）",UseDescriptionForTitle=true,ShowNewFolderButton=false};
            if (pick.ShowDialog(this)!=DialogResult.OK) return null;
            directory = pick.SelectedPath;
        }
        if(!await importLock.WaitAsync(0,ct)) throw new InvalidOperationException("已有导入任务，请等待或停止后再导入。");
        try {
            return await Task.Run(()=> {
                if (directory!=null) {
                    files = Directory.EnumerateFiles(directory,"*.pdf", new EnumerationOptions {
                        RecurseSubdirectories=true,IgnoreInaccessible=true,AttributesToSkip=FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReparsePoint
                    }).Select(path=>{ct.ThrowIfCancellationRequested();return path;}).ToArray();
                }
                var entries = op=="addBatch"? args.GetProperty("entries").EnumerateArray().ToArray():[];
                int total = op=="addBatch" ? entries.Length : files.Length;
                if (total == 0) throw new InvalidOperationException("未找到可导入的文件。");
                List<object> results = [];
                List<string> errors = [];
                for (int i=0;i<total && !ct.IsCancellationRequested;i++) {
                    try {
                        if (op=="addBatch") {
                            var entry=entries[i];
                            var result=db.Handle("addEntry",EntryForImport(entry,collection));
                            results.Add(result);
                            var attachment=Str(entry,"attachment");
                            if (bibRoot!=null && attachment.Length>0 && args.TryGetProperty("includePdf",out var include) && include.ValueKind==JsonValueKind.True) {
                                string path=CheckAttachment(bibRoot,attachment);
                                string paperId=Str(JsonSerializer.SerializeToElement(result,Json),"id");
                                if (paperId.Length>0) db.ImportPdf(path,null,paperId);
                            }
                        } else {
                            if (!Path.GetExtension(files[i]).Equals(".pdf",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("请拖入 PDF 文件。");
                            results.Add(db.ImportPdf(files[i],collection.Length>0?collection:null,attach.Length>0?attach:null));
                        }
                    } catch(Exception ex) when (ex is not OperationCanceledException) {
                        string name=op=="addBatch"? Str(entries[i],"title"):Path.GetFileName(files[i]);
                        string reason=ex is ArgumentException or InvalidDataException or InvalidOperationException?ex.Message:"文件无法读取或附件路径无效";
                        errors.Add(name+" · "+reason);
                    }
                    if (i%10==0 || i+1==total) Send(new {evt="progress",job,done=i+1,total});
                    if (i==0 || (i+1)%50==0) StartIndex();
                }
                return new { results,errors,stopped=ct.IsCancellationRequested };
            });
        } finally {importLock.Release();StartIndex();}
    }

    internal static JsonElement EntryForImport(JsonElement entry,string collection)
    {
        if (string.IsNullOrWhiteSpace(collection)) return JsonSerializer.SerializeToElement(new {entry},Json);
        // Keep the source library's collections and add the destination in the same DB transaction.
        var fields = entry.EnumerateObject().ToDictionary(property=>property.Name,property=>property.Value);
        string[] source = fields.TryGetValue("collections",out var groups) ? groups.Deserialize<string[]>(Json) ?? [] : [];
        fields["collections"] = JsonSerializer.SerializeToElement(
            source.Append(collection.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToArray(),Json);
        return JsonSerializer.SerializeToElement(new {entry=fields},Json);
    }

    // Write beside the destination so a failed conversion, cancellation or full disk
    // cannot truncate an older bibliography. Only publish the complete, flushed file.
    async Task<bool> ExportManuscript(JsonElement args,CancellationToken ct)
    {
        var format=Str(args,"format");
        if(format is not ("md" or "docx" or "tex"))throw new ArgumentException("稿件格式不支持。");
        var record=args.GetProperty("record");
        using SaveFileDialog save=new() {Title="导出论文正文与引用",Filter=$"{format.ToUpperInvariant()} 文件|*.{format}",
            DefaultExt=format,FileName=$"PaperLume-Manuscript-{DateTime.Now:yyyyMMdd-HHmmss}.{format}",
            AddExtension=true,OverwritePrompt=true};
        if(save.ShowDialog(this)!=DialogResult.OK)return false;
        if(!Path.GetExtension(save.FileName).Equals("."+format,StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("请保留正确的文件扩展名。");
        var path=save.FileName;
        await Task.Run(()=>WriteBytes(path,Manuscript.Format(record,format),ct),ct);
        return true;
    }

    internal static Task WriteExport(string target,string text,CancellationToken ct) =>
        WriteBytes(target,new UTF8Encoding(false,true).GetBytes(text),ct);

    internal static async Task WriteBytes(string target,byte[] bytes,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var staging=Path.Combine(Path.GetDirectoryName(target)!, ".paperlume-"+Guid.NewGuid().ToString("N")+".part");
        var staged=false;
        try {
            await using (var file=new FileStream(staging,FileMode.CreateNew,FileAccess.Write,FileShare.None,65536,FileOptions.Asynchronous)) {
                staged=true;
                await file.WriteAsync(bytes,ct);
                file.Flush(flushToDisk:true);
            }
            ct.ThrowIfCancellationRequested();
            File.Move(staging,target,overwrite:true);
            staged=false;
        } finally {
            if(staged) File.Delete(staging);
        }
    }

    // A bibliography may only reference PDF files inside its own selected export directory.
    internal static string CheckAttachment(string root,string relative)
    {
        if (Path.IsPathRooted(relative) || relative.Contains(':') || !relative.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("附件不是导出目录内的相对 PDF 路径。");
        var current=Path.GetFullPath(root);
        foreach (var part in relative.Split('/','\\')) {
            if (part.Length==0 || part=="." || part==".." || part.TrimEnd(' ','.')!=part || part.IndexOfAny(Path.GetInvalidFileNameChars())>=0)
                throw new InvalidDataException("附件路径无效。");
            current=Path.Combine(current,part);
            if ((File.GetAttributes(current) & FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("不跟随链接附件。");
        }
        return current;
    }
}
