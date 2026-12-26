using System.Net;
using System.Text.Json;
using static TranslationTests.Fixture;

namespace TranslationTests;

internal static class Program
{
    public static async Task<int> Main()
    {
        Func<Task>[] tests = [
            WriterChecks.ModelAndCache, WriterChecks.PrivacyAndRejections, WriterChecks.GitBoundary, WriterChecks.FileAssociations, WriterChecks.DraftExports,
            RequestAndStream, AstraRequest, CacheAndKeys, MissingKey, ArgumentValidation, MaximumLengths,
            HttpErrors, EventErrors, UnexpectedEnd, DisconnectedSocket, BadJson,
            InvalidText, NetworkErrors, CancelBeforeRequest, CancelDuringRead, CancelBeforeCompletion
        ];
        var failed = 0;
        foreach (var test in tests)
        {
            var stdout = Console.Out;
            var stderr = Console.Error;
            using var capture = new StringWriter();
            try
            {
                Console.SetOut(capture);
                Console.SetError(capture);
                await test().WaitAsync(TimeSpan.FromSeconds(8));
                NoSecret(capture.ToString());
                stdout.WriteLine("PASS " + test.Method.Name);
            }
            catch (Exception ex)
            {
                // Never print exception bodies, payloads or raw output from the transport.
                var reason = ex is Assertion && !ex.Message.Contains(Token) ? ex.Message : ex.GetType().Name;
                stderr.WriteLine("FAIL " + test.Method.Name + ": " + reason);
                failed++;
            }
            finally
            {
                Console.SetOut(stdout);
                Console.SetError(stderr);
            }
        }
        Console.WriteLine($"{tests.Length - failed}/{tests.Length} service test groups passed; in-memory HTTP only.");
        return failed == 0 ? 0 : 1;
    }

    static async Task RequestAndStream()
    {
        using var f = new Fixture { Credential = " " + Token + " " };
        var terms = "attention = 注意力";
        f.Handler.OnSend = async (request, ct) =>
        {
            Check(request.Method == HttpMethod.Post && request.RequestUri?.AbsoluteUri == "https://api.openai.com/v1/responses",
                "Unexpected destination or method.");
            Check(request.Headers.Authorization?.Scheme == "Bearer" && request.Headers.Authorization.Parameter == Token,
                "Missing authorization.");
            Check(request.Content?.Headers.ContentType?.MediaType == "application/json", "Expected JSON.");
            string body = await request.Content!.ReadAsStringAsync(ct);
            NoSecret(body);
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            Check(root.GetProperty("stream").GetBoolean() && !root.GetProperty("store").GetBoolean(),
                "Expected streaming and store=false.");
            Check(root.GetProperty("model").GetString() == Model && root.GetProperty("input").GetString() == Input,
                "Wrong model or source.");
            var instruction = root.GetProperty("instructions").GetString()!;
            Check(instruction.Contains("简体中文") && instruction.Contains(terms) && !instruction.Contains(Input),
                "Wrong target, missing glossary or source in instructions.");
            Check(root.EnumerateObject().Count() == 5, "Unexpected metadata in payload.");
            return Stream(": heartbeat\r\nevent: response.created\r\n" +
                "data: {\"type\":\"response.created\"}\r\n\r\n" +
                "data: {\"type\":\"response.output_text.delta\",\"delta\":\"  注意\"}\r\n\r\n" +
                Delta("力 [5] ") + "data: {\"type\":\"response.output_text.done\"}\n\n" +
                Done + Delta("after-completion"), size: 1);
        };
        var result = await f.Run(Args(text: "  " + Input + "\n", glossary: terms),
            observe: _ => Check(f.Writes == 0, "Committed before completion."));
        Check(f.Handler.Calls == 1 && f.KeyReads == 1, "Unexpected request count.");
        Check(f.Deltas.SequenceEqual(["  注意", "力 [5] "]), "UTF-8 chunks, ordering or completion incorrect.");
        Check(result.GetProperty("text").GetString() == "注意力 [5]" && !result.GetProperty("cached").GetBoolean(),
            "Wrong final text.");
        Check(f.Writes == 1 && f.Cache.Values.Single() == "注意力 [5]", "Cache did not commit exactly once.");
    }

    static async Task AstraRequest()
    {
        using var f = new Fixture();
        f.Handler.OnSend = async (request, ct) =>
        {
            using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct));
            var req = json.RootElement;
            Check(req.GetProperty("model").GetString() == "gpt-6.3-astra", "Wrong Astra model.");
            Check(req.GetProperty("reasoning").GetProperty("effort").GetString() == "medium", "Wrong reasoning effort.");
            Check(req.GetProperty("stream").GetBoolean() && !req.GetProperty("store").GetBoolean(), "Invalid response options.");
            return Stream(Delta("检查") + Done);
        };
        var args = Args(model: "gpt-6.3-astra");
        await f.Run(args);
        var cached = await f.Run(args);
        Check(cached.GetProperty("cached").GetBoolean() && f.Handler.Calls == 1, "Astra medium cache missed.");
        Check(PaperLume.Translation.Effort("gpt-6.3-astra")=="medium" &&
              PaperLume.Translation.Effort("other")=="", "Incorrect per-model effort.");
    }

    static async Task CacheAndKeys()
    {
        using var f = new Fixture();
        f.Reply(Delta("译文") + Done);
        var miss = await f.Run(Args(cachedOnly: true));
        Check(!miss.GetProperty("cached").GetBoolean() && miss.GetProperty("text").GetString() == "",
            "Expected explicit miss.");
        Check(f.KeyReads == 0 && f.Handler.Calls == 0, "Cache-only miss accessed the key or network.");
        await f.Run();
        f.Credential = null;
        foreach (var args in new[] { Args(cachedOnly: true), Args(text: "\n" + Input + " "), Args() })
        {
            var hit = await f.Run(args);
            Check(hit.GetProperty("cached").GetBoolean() && hit.GetProperty("text").GetString() == "译文", "Cache hit missed.");
        }
        Check(f.Deltas.Count == 1 && f.KeyReads == 1 && f.Handler.Calls == 1, "Hit unexpectedly streamed or used network.");
        Check(f.Reads.Distinct().Count() == 1, "Equivalent text produced non-equivalent keys.");
        foreach (var args in new[] {
            Args(text: "other", cachedOnly: true), Args(model: "other", cachedOnly: true),
            Args(target: "日本語", cachedOnly: true), Args(glossary: "A = B", cachedOnly: true)
        })
        {
            var result = await f.Run(args);
            Check(!result.GetProperty("cached").GetBoolean(), "Incorrectly shared translation between different settings.");
        }
        Check(f.Reads.Distinct().Count() == 5 && f.Reads.All(k => k.Length == 64 && k.All(Uri.IsHexDigit)),
            "Invalid or colliding cache keys.");
        Check(f.KeyReads == 1 && f.Handler.Calls == 1 && f.Writes == 1, "Cache-only lookup triggered work.");
    }

    static async Task MissingKey()
    {
        using var f = new Fixture();
        foreach (var key in new string?[] { null, "", "\n  " })
        {
            f.Credential = key;
            await Reject<InvalidOperationException>(() => f.Run(), "OPENAI_API_KEY");
        }
        Check(f.Handler.Calls == 0 && f.Writes == 0, "Missing credential unexpectedly sent a request.");
    }

    static async Task ArgumentValidation()
    {
        using var f = new Fixture();
        foreach (var args in new[] {
            Args(model: "a/b"), Args(model: ""), Args(model: new string('x', 121)), Args(target: "invalid"),
            Args(text: " \t"), Args(text: new string('a', 18_001)), Args(glossary: new string('a', 2_001))
        })
            await Reject<ArgumentException>(() => f.Run(args));
        Check(f.Reads.Count == 0 && f.KeyReads == 0 && f.Handler.Calls == 0 && f.Writes == 0, "Invalid arguments were used.");
    }

    static async Task MaximumLengths()
    {
        using var f = new Fixture();
        f.Reply(Delta("ok") + Done);
        foreach (var target in new[] { "简体中文", "繁體中文", "English", "日本語", "한국어", "Deutsch", "Français" })
            await f.Run(Args(new string('文', 18_000), target, new string('m', 120), new string('t', 2_000)));
        Check(f.Handler.Calls == 7 && f.Writes == 7, "Valid boundary requests were rejected or shared.");
    }

    static async Task HttpErrors()
    {
        using var f = new Fixture();
        var cases = new Dictionary<int, string> {
            [400] = "参数", [401] = "密钥", [403] = "权限", [404] = "模型", [429] = "额度", [500] = "500", [302] = "302"
        };
        foreach (var (status, expected) in cases)
        {
            f.Handler.OnSend = (_, _) => Task.FromResult(new HttpResponseMessage((HttpStatusCode)status) {
                ReasonPhrase = Token, Content = new StringContent(Token)
            });
            await Reject<InvalidOperationException>(() => f.Run(), expected);
        }
        Check(f.Handler.Calls == cases.Count && f.Writes == 0 && f.Deltas.Count == 0,
            "HTTP error leaked content, cached text or retried.");
    }

    static async Task EventErrors()
    {
        using var f = new Fixture();
        foreach (string type in new[] { "response.refusal.done", "response.incomplete", "response.failed", "error" })
        {
            f.Reply(Delta("部分") + "data: " + JsonSerializer.Serialize(new { type, message = Token }) + "\n\n" + Done);
            await Reject<InvalidOperationException>(() => f.Run(), "未完成");
        }
        Check(f.Writes == 0 && f.Deltas.Count == 4 && f.Deltas.All(p => p == "部分"), "Failed event saved partial text.");
    }

    static async Task UnexpectedEnd()
    {
        using var f = new Fixture();
        foreach (var tail in new[] { "", "data: [DONE]\n\n", "data: {\"type\":\"response.output_text.done\"}\n\n" })
        {
            f.Reply(Delta("片段") + tail);
            await Reject<InvalidOperationException>(() => f.Run(), "中断");
        }
        Check(f.Writes == 0 && f.Deltas.Count == 3, "EOF without response.completed was treated as success.");
    }

    static async Task DisconnectedSocket()
    {
        using var f = new Fixture();
        f.Reply(Delta("片段"), End.Disconnect);
        await Reject<InvalidOperationException>(() => f.Run(), "中断");
        Check(f.Writes == 0 && f.Deltas.Count == 1, "Interrupted connection committed partial content.");
    }

    static async Task BadJson()
    {
        using var f = new Fixture();
        f.Reply(Delta("片段") + "data: {\"message\":\"" + Token + "\"\n\n");
        await Reject<InvalidOperationException>(() => f.Run(), "无法识别");
        Check(f.Writes == 0 && f.Deltas.Count == 1, "Malformed payload committed partial content.");
    }

    static async Task InvalidText()
    {
        using var f = new Fixture();
        f.Reply(Delta(" \n ") + Done);
        await Reject<InvalidOperationException>(() => f.Run(), "没有收到");
        f.Reply(Delta(new string('x', 120_001)) + Done);
        await Reject<InvalidOperationException>(() => f.Run(), "过长");
        Check(f.Writes == 0, "Invalid response committed.");
    }

    static async Task NetworkErrors()
    {
        using var f = new Fixture();
        f.Handler.OnSend = (_, _) => throw new HttpRequestException(Token);
        await Reject<InvalidOperationException>(() => f.Run(), "连接");
        f.Handler.OnSend = (_, _) => throw new TaskCanceledException(Token);
        await Reject<TimeoutException>(() => f.Run(), "超时");
        Check(f.Writes == 0 && f.Deltas.Count == 0, "Failed network call saved content.");
    }

    static async Task CancelBeforeRequest()
    {
        using var f = new Fixture();
        using var source = new CancellationTokenSource();
        source.Cancel();
        await Reject<OperationCanceledException>(() => f.Run(ct: source.Token));
        Check(f.Handler.Calls == 0 && f.Writes == 0, "Pre-cancelled request sent or saved content.");
    }

    static async Task CancelDuringRead()
    {
        using var f = new Fixture();
        using var source = new CancellationTokenSource();
        var first = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        f.Reply(Delta("片段"), End.WaitForCancellation);
        var result = f.Run(ct: source.Token, observe: _ => first.TrySetResult());
        await first.Task.WaitAsync(TimeSpan.FromSeconds(2));
        Check(!result.IsCompleted, "Expected stream to remain pending.");
        source.Cancel();
        await Reject<OperationCanceledException>(() => result);
        Check(f.Writes == 0 && f.Deltas.Count == 1, "Cancellation saved partial content.");
    }

    static async Task CancelBeforeCompletion()
    {
        using var f = new Fixture();
        using var source = new CancellationTokenSource();
        f.Reply(Delta("片段") + Done);
        await Reject<OperationCanceledException>(() => f.Run(ct: source.Token, observe: _ => source.Cancel()));
        Check(f.Writes == 0 && f.Deltas.Count == 1, "Buffered completion ignored cancellation.");
    }
}
