using Microsoft.Data.Sqlite;
using PaperLume;
using System.Diagnostics;
using System.Text.Json;

internal static class Bench
{
    private static double Measure(string label, int n, Action run, double threshold = double.PositiveInfinity)
    {
        run();
        var samples = new double[n];
        for (int i=0;i<n;++i)
        {
            long start = Stopwatch.GetTimestamp();
            run();
            samples[i] = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
        }
        Array.Sort(samples);
        var p95 = samples[(int)Math.Ceiling(n*.95)-1];
        string status = p95 <= threshold ? "" : "  [review]";
        Console.WriteLine($"{label,-35} n={n,3} p50={samples[(n-1)/2],8:F3} ms   p95={p95,8:F3} ms{status}");
        return p95;
    }

    public static void Run(string root)
    {
        const int papers=500, pages=10;
        Directory.CreateDirectory(root);
        using var db = new LibraryStore(root);
        var fixture = PdfSample.Write(root,"bench",pageCount:pages,lines:35);
        var ids = new List<string>();
        int index = 0;
        var fixtures = Enumerable.Range(1,21).Select(i =>
            PdfSample.Write(root,"tmp_"+i,pageCount:pages,lines:35,suffix:i.ToString())).ToArray();
        Measure("copy + hash + SQLite (10 pages)",20,()=>db.ImportPdf(fixtures[index++]));
        var start = Stopwatch.GetTimestamp();
        int completed = 0;
        db.IndexPending(default,_=>++completed);
        Console.WriteLine($"Sequential decode + index {completed*pages} generated pages took {Stopwatch.GetElapsedTime(start).TotalMilliseconds:F1} ms.");
        Measure("identical file import",20,()=>db.ImportPdf(fixture));
        Measure("add metadata entry",papers-1,()=>
        {
            var result=(LibraryStore.ImportResult)db.Handle("addEntry",JsonSerializer.SerializeToElement(new {entry=new {
                title="Synthetic article "+(++index), authors="Test Author; Local Writer", year="2026",
                @abstract=new string('文',250), doi="10.0000/"+index,tags=new[]{"测试","检索"},collections=new[]{"主题"}
            }}));
            ids.Add(result.id);
        }, 20);
        // Seed only synthetic body rows for a reproducible FTS stress test. No external PDFs are opened.
        using (var source=new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource=Path.Combine(root,"library.sqlite3"),Pooling=false
        }.ToString()))
        {
            source.Open();
            using var tx=source.BeginTransaction();
            using var cmd=source.CreateCommand();
            cmd.Transaction=tx;
            cmd.CommandText="INSERT INTO body(paperId,page,text) VALUES(@0,@1,@2)";
            cmd.Parameters.Add("@0",SqliteType.Text);
            cmd.Parameters.Add("@1",SqliteType.Integer);
            cmd.Parameters.Add("@2",SqliteType.Text);
            var paragraph = string.Concat(Enumerable.Repeat("Indexed discussions of information retrieval and model evaluation in scientific writing. 这里包含中文检索与证据。 ", 18));
            for (int i=0;i<ids.Count;++i)
            {
                cmd.Parameters[0].Value=ids[i];
                for (int j=1;j<=pages;++j)
                {
                    cmd.Parameters[1].Value=j;
                    cmd.Parameters[2].Value=paragraph+$" Unique number p{i:D4}j{j:D2}."+ (j==6?" 示例词组测试。":"");
                    cmd.ExecuteNonQuery();
                }
            }
            tx.Commit();
        }
        var patches=Enumerable.Range(1,101).Select(n=>JsonSerializer.SerializeToElement(
            new {id=ids[0],patch=new {page=(n%10)+1,openedAt="2000-01-01T09:00:00.000Z"}})).ToArray();
        int update=0;
        Measure("save reading progress",100,()=>db.Handle("update",patches[update++]),16);
        db.PutTranslation("test","译文");
        Measure("cache hit",100,()=>db.GetTranslation("test"),5);
        Measure("library read + JSON (522 papers)",25,()=>JsonSerializer.SerializeToUtf8Bytes(db.Handle("library",default)),60);

        void Search(string term, int count)
        {
            var request=JsonSerializer.SerializeToElement(new {query=term});
            if (JsonSerializer.SerializeToElement(db.Handle("search",request)).GetArrayLength()!=count)
                throw new Exception("Unexpected match count: "+term);
            Measure($"search '{term}'",10,()=>db.Handle("search",request),80);
        }
        Search("p0042j02",1);
        Search("retrieval and model",papers);
        Search("示例词组",papers);
        Search("示例",papers);
        Search("检索",papers);
        Search("XZ",0);
        Console.WriteLine($"Generated search corpus: {papers} synthetic entries x {pages} pages plus generated PDF tests.");
    }
}
