using System.Buffers;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace PaperLume;

public sealed partial class LibraryStore
{
    private static void RejectReparse(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("请使用普通本地文件夹和文件，不能使用符号链接。");
    }

    private string ManagedPath(string id)
    {
        RejectReparse(_pdfDir);
        return Path.Combine(_pdfDir, ValidId(id) + ".pdf");
    }

    public string? PdfPath(string id)
    {
        if (!Guid.TryParseExact(id, "N", out _)) return null;
        if (Read(sql => sql.Text("SELECT fingerprint FROM papers WHERE id=@0", id)) == null) return null;
        var path = ManagedPath(id);
        if (!File.Exists(path)) return null;
        RejectReparse(path);
        return path;
    }

    // Read the source once, hashing the exact bytes being copied. Never move or edit
    // the user's original file. Staging and managed files share a volume for atomic rename.
    private static string CopyAndHash(string source, string staged)
    {
        const int blockSize = 128 * 1024;
        using var input = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read, 1, FileOptions.SequentialScan);
        using var output = new FileStream(staged, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.SequentialScan);
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        byte[] buffer = ArrayPool<byte>.Shared.Rent(blockSize);
        try
        {
            int size = input.ReadAtLeast(buffer, 1024, throwOnEndOfStream: false);
            if (buffer.AsSpan(0, Math.Min(1024, size)).IndexOf("%PDF-"u8) < 0)
                throw new InvalidDataException("文件缺少 PDF 标记，请检查格式。");
            while (size > 0)
            {
                sha.AppendData(buffer, 0, size);
                output.Write(buffer, 0, size);
                size = input.Read(buffer, 0, blockSize);
            }
            output.Flush(flushToDisk: true);
            return Convert.ToHexString(sha.GetHashAndReset());
        }
        finally { ArrayPool<byte>.Shared.Return(buffer); }
    }

    public object ImportPdf(string absolutePath, string? collection = null, string? attachTo = null)
    {
        if (!Path.IsPathFullyQualified(absolutePath) || !Path.GetExtension(absolutePath).Equals(".pdf", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("请选择本地 PDF 文件。");
        if (string.IsNullOrWhiteSpace(attachTo)) attachTo = null;
        if (attachTo != null) attachTo = ValidId(attachTo);

        var name = ValidText(collection ?? "", 512);
        var title = Path.GetFileNameWithoutExtension(absolutePath).Trim();
        if (title == "") title = "未命名文献";
        RejectReparse(_pdfDir);
        var staged = Path.Combine(_pdfDir, "." + NewId() + ".part");
        string? createdFile = null;
        try
        {
            var fingerprint = CopyAndHash(absolutePath, staged);
            return Write(sql =>
            {
                if(sql.Number("SELECT 1 FROM paper_resources WHERE fingerprint=@0",fingerprint)==1)
                    throw new InvalidOperationException("此文件已作为补充资料保留，请核对正文 PDF。");
                var sameFile = sql.Text("SELECT id FROM papers WHERE fingerprint=@0", fingerprint);
                if (sameFile != null && attachTo != null && attachTo != sameFile)
                    throw new InvalidOperationException($"此文件已收录在《{Get(sql, sameFile).title}》中，未重复绑定。");
                var id = sameFile ?? attachTo ?? NewId();
                var warning = "";
                if (sameFile != null || attachTo != null)
                {
                    var old = Get(sql, id);
                    if (old.hasPdf && sameFile == null)
                        throw new InvalidOperationException("此文献已有另一个 PDF，未覆盖原文件。");
                    title = old.title;
                    if (old.deletedAt != "") warning = "已从回收站恢复同一文献。";
                    sql.Run("UPDATE papers SET deletedAt='' WHERE id=@0", id);
                }
                else
                    sql.Run("INSERT INTO papers(id,title,titleKey,addedAt,autoTitle) VALUES(@0,@1,@2,@3,1)",
                        id, title, TitleKey(title), Now());

                var destination = ManagedPath(id);
                if (sameFile == null || !File.Exists(destination))
                {
                    if (File.Exists(destination)) throw new IOException("资料目录存在同名文件，已中止导入以保护原文件。");
                    File.Move(staged, destination);
                    createdFile = destination;
                    sql.Run("UPDATE papers SET fingerprint=@1,indexState='pending',indexError='' WHERE id=@0", id, fingerprint);
                }
                else RejectReparse(destination);

                if (name != "") AddToCollections(sql, id, [name]);
                return new ImportResult(id, title, sameFile != null, warning);
            });
        }
        catch
        {
            if (createdFile != null) File.Delete(createdFile);
            throw;
        }
        finally { File.Delete(staged); }
    }

    private bool ChangeTrash(string op, string[] ids)
    {
        foreach (var id in ids) ValidId(id);
        if (op != "purge")
        {
            var stamp = op == "trash" ? Now() : "";
            return Write(sql =>
            {
                foreach (var id in ids)
                    Expect(sql.Run("UPDATE papers SET deletedAt=@1 WHERE id=@0", id, stamp), "未找到此文献。");
                return true;
            });
        }

        // A durable cleanup queue prevents accidentally deleting a live attachment if
        // a SQL transaction fails, or losing track of files locked by a PDF viewer.
        lock (_purgeGate)
        {
            Write(sql =>
            {
                foreach (var id in ids)
                {
                    var paper = Get(sql, id);
                    if (paper.deletedAt == "") throw new InvalidOperationException("仅能彻底删除回收站中的文献。");
                    if (paper.hasPdf)
                    {
                        var path = ManagedPath(id);
                        if (File.Exists(path)) RejectReparse(path);
                        sql.Run("INSERT INTO file_cleanup(id) VALUES(@0)", id);
                    }
                    sql.Run("INSERT INTO file_cleanup(id) SELECT id FROM paper_resources WHERE paper=@0 AND fingerprint IS NOT NULL",id);
                    sql.Run("DELETE FROM papers WHERE id=@0", id);
                }
                PurgeSettings(sql, ids);
                return true;
            });
            CleanPurged();
        }
        return true;
    }

    // Per-paper settings and the shared graph are in the same transaction as the
    // paper deletion. Parse each shared value once for the entire batch. An invalid
    // graph aborts the purge, preserving all papers, notes and attachment references.
    private static void PurgeSettings(Session sql, string[] ids)
    {
        if (ids.Length == 0) return;
        var removed = ids.ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var id in removed)
            sql.Run("DELETE FROM settings WHERE key COLLATE NOCASE IN (@0,@1)", "mind." + id, "draft." + id);

        foreach (var key in new[] { "graph.catalog", "graph.criteria", "graph.edges" })
        {
            var value = sql.Text("SELECT value FROM settings WHERE key=@0", key);
            if (string.IsNullOrWhiteSpace(value)) continue;
            try
            {
                var root = JsonNode.Parse(value);
                bool changed = false;
                if (key == "graph.edges")
                {
                    if (root is not JsonArray edges) throw new JsonException();
                    for (int i = edges.Count - 1; i >= 0; --i)
                    {
                        if (edges[i] is not JsonObject edge ||
                            edge["from"] is not JsonValue from || !from.TryGetValue<string>(out var source) ||
                            edge["to"] is not JsonValue to || !to.TryGetValue<string>(out var target))
                            throw new JsonException();
                        if (!removed.Contains(source) && !removed.Contains(target)) continue;
                        edges.RemoveAt(i);
                        changed = true;
                    }
                }
                else
                {
                    if (root is not JsonObject entries) throw new JsonException();
                    foreach (var id in entries.Select(entry => entry.Key).Where(removed.Contains).ToArray())
                        changed |= entries.Remove(id);
                }
                if (!changed) continue;
                var cleaned = root.ToJsonString(new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
                sql.Run("UPDATE settings SET value=@1 WHERE key=@0", key, cleaned);
            }
            catch (Exception ex) when (ex is JsonException or ArgumentException or InvalidOperationException)
            {
                throw new InvalidOperationException($"文献关系数据 {key} 格式异常。为保留其他文献的内容，已取消整批删除。", ex);
            }
        }
    }

    private void CleanPurged()
    {
        var ids = Read(sql => sql.List("""
            SELECT id FROM file_cleanup WHERE NOT EXISTS (SELECT 1 FROM papers p WHERE p.id=file_cleanup.id)
            AND NOT EXISTS (SELECT 1 FROM paper_resources r WHERE r.id=file_cleanup.id)
            """, r => r.GetString(0)));
        if (ids.Count == 0) return;
        var done = new List<string>();
        foreach (var id in ids)
        {
            var path = ManagedPath(id);
            try
            {
                if (File.Exists(path)) RejectReparse(path);
                File.Delete(path);
                done.Add(id);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // Leave the committed queue record for retry on the next app launch.
            }
        }
        if (done.Count != 0) Write(sql =>
        {
            foreach (var id in done) sql.Run("DELETE FROM file_cleanup WHERE id=@0", id);
            return true;
        });
    }

    /// <summary>Only call with a destination obtained from the native save dialog.</summary>
    public void Backup(string absolutePath, CancellationToken ct = default, bool overwrite = false)
    {
        if (!Path.IsPathFullyQualified(absolutePath) || !Path.GetExtension(absolutePath).Equals(".zip", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("请选择本地 ZIP 备份文件。");
        if (!overwrite && File.Exists(absolutePath)) throw new IOException("已有同名备份，请更换文件名。");
        var staging = Path.Combine(Path.GetDirectoryName(absolutePath)!, ".paperlume-" + NewId() + ".part");
        var snapshot = _db + "." + NewId() + ".snapshot";
        lock (_purgeGate)
        {
            try
            {
                ct.ThrowIfCancellationRequested();
                var ids = new List<string>();
                using (var db = Open())
                using (var dest = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = snapshot, Pooling = false }.ToString()))
                {
                    dest.Open();
                    db.BackupDatabase(dest);
                    using var cmd = dest.CreateCommand();
                    cmd.CommandText = "SELECT id FROM papers WHERE fingerprint IS NOT NULL UNION SELECT id FROM paper_resources WHERE fingerprint IS NOT NULL ORDER BY id";
                    using var reader = cmd.ExecuteReader();
                    while (reader.Read()) ids.Add(ValidId(reader.GetString(0)));
                }
                using (var file = new FileStream(staging, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
                {
                    void Add(string source, string entry, CompressionLevel compression)
                    {
                        ct.ThrowIfCancellationRequested();
                        if (!File.Exists(source)) throw new IOException($"缺少 {entry}，未生成不完整备份。");
                        RejectReparse(source);
                        using var input = File.OpenRead(source);
                        using var output = zip.CreateEntry(entry, compression).Open();
                        input.CopyToAsync(output, ct).GetAwaiter().GetResult();
                    }
                    Add(snapshot, "library.sqlite3", CompressionLevel.Fastest);
                    foreach (var id in ids)
                        Add(ManagedPath(id), "papers/" + id + ".pdf", CompressionLevel.NoCompression);
                    foreach(var image in Figures.All(Path.GetDirectoryName(_db)!)){
                        ct.ThrowIfCancellationRequested();
                        using var part=zip.CreateEntry("figures/"+image.name,CompressionLevel.NoCompression).Open();
                        part.Write(image.bytes);
                    }
                }
                ct.ThrowIfCancellationRequested();
                File.Move(staging, absolutePath, overwrite);
            }
            finally
            {
                File.Delete(staging);
                File.Delete(snapshot);
            }
        }
    }
}
