using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    private sealed record Region(double x, double y, double w, double h);
    private sealed record Note(
        string id, string paperId, int page, string text, string comment, string color,
        Region[] rects, string createdAt);

    private static List<Note> Notes(Session sql, string paperId)
    {
        const string select = "SELECT id,paperId,page,text,comment,color,rects,createdAt FROM notes ";
        const string order = " ORDER BY paperId,page,createdAt";
        var query = select + (paperId == "" ? "" : "WHERE paperId=@0") + order;
        return sql.List(query, r => new Note(
            r.GetString(0), r.GetString(1), r.GetInt32(2), r.GetString(3), r.GetString(4),
            r.GetString(5), JsonSerializer.Deserialize<Region[]>(r.GetString(6))!, r.GetString(7)),
            paperId == "" ? [] : [ValidId(paperId)]);
    }

    private static Region[] Regions(JsonElement input)
    {
        if (!input.TryGetProperty("rects", out var rects)) return [];
        if (rects.ValueKind != JsonValueKind.Array || rects.GetArrayLength() > 8192)
            throw new ArgumentException("高亮区域格式无效或区域过多。");
        var result = new List<Region>();
        static double Coordinate(JsonElement rect, string key)
        {
            if (Required(rect, key).TryGetDouble(out var n) && double.IsFinite(n)) return n;
            throw new ArgumentException("高亮坐标无效。");
        }
        foreach (var rect in rects.EnumerateArray())
        {
            var x = Coordinate(rect, "x");
            var y = Coordinate(rect, "y");
            var endX = Math.Min(x + Coordinate(rect, "w"), 1);
            var endY = Math.Min(y + Coordinate(rect, "h"), 1);
            x = Math.Max(0, x);
            y = Math.Max(0, y);
            if (x >= endX || y >= endY)
                throw new ArgumentException("高亮区域位于页面外。");
            result.Add(new Region(x, y, endX - x, endY - y));
        }
        return result.ToArray();
    }

    private static Note SaveNote(Session sql, JsonElement input)
    {
        var paperId = Id(input, "paperId");
        var id = Str(input, "id", 32);
        var page = Int(input, "page", 1);
        var text = Str(input, "text", 256_000, trim: false);
        var comment = Str(input, "comment", 256_000, trim: false);
        var color = Color(input, "#F8D573");
        var rects = Regions(input);
        if (string.IsNullOrWhiteSpace(text) && string.IsNullOrWhiteSpace(comment) && rects.Length == 0)
            throw new ArgumentException("请填写批注或选择要高亮的文字。");
        string createdAt;
        if (id.Length == 0)
        {
            if (sql.Text("SELECT id FROM papers WHERE id=@0", paperId) == null)
                throw new InvalidOperationException("未找到此文献。");
            id = NewId();
            createdAt = Now();
            sql.Run("INSERT INTO notes VALUES(@0,@1,@2,@3,@4,@5,@6,@7)",
                id, paperId, page, text, comment, color, JsonSerializer.Serialize(rects), createdAt);
        }
        else
        {
            id = ValidId(id);
            createdAt = sql.Text("SELECT createdAt FROM notes WHERE id=@0 AND paperId=@1", id, paperId)
                ?? throw new InvalidOperationException("未找到此批注。");
            sql.Run("""
                UPDATE notes SET page=@2,text=@3,comment=@4,color=@5,rects=@6
                WHERE id=@0 AND paperId=@1
                """, id, paperId, page, text, comment, color, JsonSerializer.Serialize(rects));
        }
        return new Note(id, paperId, page, text, comment, color, rects, createdAt);
    }
}
