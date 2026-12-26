using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace PaperLume;

internal static class OpenAiStream
{
    internal static readonly HttpClient Client = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(12),
        PooledConnectionLifetime = TimeSpan.FromMinutes(4), AutomaticDecompression = DecompressionMethods.All
    }) { Timeout = Timeout.InfiniteTimeSpan };
    internal static async Task<string> Send(HttpClient http, object payload, string token, Action<string> delta,
        CancellationToken ct, Action? connected=null, bool writing=false)
    {
        string mode=writing?"写作":"翻译", output=writing?"建议":"译文";
        var delay=TimeSpan.FromSeconds(writing?480:45);
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/responses");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Trim());
        // Negotiate HTTP/2 on supported routes while preserving local proxy compatibility.
        request.Version = HttpVersion.Version20;
        request.VersionPolicy = HttpVersionPolicy.RequestVersionOrLower;
        request.Content = JsonContent.Create(payload);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(delay);
        try
        {
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                // API error bodies can include identifiers or part of a credential. Never forward them.
                throw new InvalidOperationException((int)response.StatusCode switch
                {
                    400 => "请求参数未被接受，请检查所选模型是否支持 Responses API。",
                    401 => "OpenAI 未接受当前密钥，请检查环境变量。",
                    403 => "当前项目无权限使用此接口或模型。",
                    404 => writing?"当前项目无法使用写作模型。":"模型不可用，请在设置中更换模型。",
                    429 => "请求过多或额度不足，请检查 API 额度后重试。",
                    _ => $"OpenAI 暂时无法处理请求（HTTP {(int)response.StatusCode}）。"
                });
            }
            connected?.Invoke();
            using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(timeout.Token), Encoding.UTF8);
            StringBuilder result = new();
            while (await reader.ReadLineAsync(timeout.Token) is { } line)
            {
                if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
                var data = line[5..].Trim();
                if (data == "[DONE]") break;
                using var doc = JsonDocument.Parse(data);
                var root = doc.RootElement;
                if (!root.TryGetProperty("type", out var type)) continue;
                switch (type.GetString())
                {
                    case "response.output_text.delta":
                        var piece = root.GetProperty("delta").GetString() ?? "";
                        if (result.Length + piece.Length > 120000) throw new InvalidOperationException("返回文本过长，请缩短选区。");
                        result.Append(piece);
                        delta(piece);
                        timeout.CancelAfter(delay);
                        break;
                    case "response.completed":
                        var text = result.ToString().Trim();
                        if (text.Length == 0) throw new InvalidOperationException($"没有收到{output}，请调整选区后重试。");
                        ct.ThrowIfCancellationRequested();
                        return text;
                    case "response.refusal.done":
                    case "response.incomplete":
                    case "response.failed":
                    case "error":
                        throw new InvalidOperationException(writing?"写作未完成，已保留原稿。":"翻译未完成，已保留收到的片段，未写入缓存。");
                }
            }
            throw new InvalidOperationException($"{mode}连接中断，{output}不完整。");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { throw new TimeoutException($"等待{output}超时，请检查网络后重试。"); }
        catch (HttpRequestException) { throw new InvalidOperationException("无法连接 OpenAI，请检查网络和系统代理。"); }
        catch (IOException) { throw new InvalidOperationException($"{mode}连接中断，{output}不完整。"); }
        catch (JsonException) { throw new InvalidOperationException($"无法识别{mode}服务返回的数据。"); }
    }
}
