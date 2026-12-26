using System.Net;
using System.Text;
using System.Text.Json;
using PaperLume;

namespace TranslationTests;

// This handler never delegates to a real HTTP transport, even for unexpected requests.
internal sealed class Stub : HttpMessageHandler
{
    public int Calls;
    public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> OnSend { get; set; }
        = (_, _) => throw new Assertion("Unexpected HTTP request.");

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        Interlocked.Increment(ref Calls);
        return OnSend(request, ct);
    }
}

internal sealed class Assertion(string message) : Exception(message);

internal enum End { Eof, Disconnect, WaitForCancellation }

// Split UTF-8 chars, SSE records, and JSON tokens at arbitrary byte boundaries.
internal sealed class Chunked(string body, End end, int size) : MemoryStream(Encoding.UTF8.GetBytes(body))
{
    public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        if (Position == Length)
        {
            if (end == End.Disconnect) throw new IOException("simulated interruption");
            if (end == End.WaitForCancellation) await Task.Delay(Timeout.InfiniteTimeSpan, ct);
        }
        return await base.ReadAsync(buffer[..Math.Min(size, buffer.Length)], ct);
    }
}

internal sealed class Fixture : IDisposable
{
    public const string Token = "PAPERLUME-SYNTHETIC-TEST-ONLY";
    public const string Done = "data: {\"type\":\"response.completed\"}\n\n";
    public const string Model = "test-model";
    public const string Input = "Test text. [5]";
    public readonly Stub Handler = new();
    public readonly List<string> Deltas = [];
    public readonly Dictionary<string, string> Cache = [];
    public readonly List<string> Reads = [];
    public string? Credential = Token;
    public int Writes;
    public int KeyReads;
    readonly Translation translator;
    readonly HttpClient client;

    public Fixture()
    {
        client = new HttpClient(Handler) { Timeout = Timeout.InfiniteTimeSpan };
        translator = new Translation(
            key => { Reads.Add(key); return Cache.GetValueOrDefault(key); },
            (key, text) => { Cache[key] = text; Writes++; },
            () => { KeyReads++; return Credential; },
            client);
    }

    public static JsonElement Args(string text = Input, string target = "简体中文", string model = Model,
        string glossary = "", bool cachedOnly = false)
        => JsonSerializer.SerializeToElement(new { text, target, model, glossary, cachedOnly });

    public static string Delta(string text) =>
        "data: " + JsonSerializer.Serialize(new { type = "response.output_text.delta", delta = text }) + "\n\n";

    public static HttpResponseMessage Stream(string body, End end = End.Eof, int size = 1024)
        => new(HttpStatusCode.OK) { Content = new StreamContent(new Chunked(body, end, size)) };

    public void Reply(string body, End end = End.Eof, int size = 1024)
        => Handler.OnSend = (_, _) => Task.FromResult(Stream(body, end, size));

    public async Task<JsonElement> Run(JsonElement? args = null, CancellationToken ct = default, Action<string>? observe = null)
    {
        var result = await translator.Run(args ?? Args(), piece =>
        {
            NoSecret(piece);
            Deltas.Add(piece);
            observe?.Invoke(piece);
        }, ct);
        var json = JsonSerializer.SerializeToElement(result);
        NoSecret(json.GetRawText());
        return json;
    }

    public static void Check(bool condition, string message)
    {
        if (!condition) throw new Assertion(message);
    }

    public static void NoSecret(string text)
    {
        Check(!text.Contains(Token, StringComparison.Ordinal), "Synthetic credential became visible.");
    }

    public static async Task Reject<T>(Func<Task> run, string contains = "") where T : Exception
    {
        try { await run(); }
        catch (Exception e)
        {
            NoSecret(e.ToString());
            Check(e is T, "Expected " + typeof(T).Name + " but got " + e.GetType().Name + ".");
            Check(e.Message.Contains(contains, StringComparison.Ordinal), "Missing user-facing diagnostic.");
            return;
        }
        throw new Assertion("Expected request to fail.");
    }

    public void Dispose()
    {
        client.Dispose();
        NoSecret(string.Join("", Reads.Concat(Cache.Keys).Concat(Cache.Values).Concat(Deltas)));
    }
}
