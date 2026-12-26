using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PaperLume;

internal record LaunchTarget(string Kind, string Value="", int Page=0, string Section="", bool Tex=false, string Project="", string Other="", int OtherPage=0)
{
    internal static LaunchTarget? Parse(string argument)
    {
        if(argument.Length is 0 or >4000 || argument.Any(char.IsControl))return null;
        if(argument.StartsWith("paperlume:",StringComparison.OrdinalIgnoreCase)){
            var pair=Regex.Match(argument,@"^paperlume://project/([a-z][a-z0-9_-]{0,47})/compare/([a-fA-F0-9]{32})/([1-9][0-9]{0,5})/([a-fA-F0-9]{32})/([1-9][0-9]{0,5})\z",RegexOptions.CultureInvariant);
            if(pair.Success&&!pair.Groups[2].Value.Equals(pair.Groups[4].Value,StringComparison.OrdinalIgnoreCase))
                return new("compare",pair.Groups[2].Value.ToLowerInvariant(),int.Parse(pair.Groups[3].Value),
                    Project:pair.Groups[1].Value,Other:pair.Groups[4].Value.ToLowerInvariant(),OtherPage:int.Parse(pair.Groups[5].Value));
            var resource=Regex.Match(argument,@"^paperlume://project/([a-z][a-z0-9_-]{0,47})/resource/([a-fA-F0-9]{32})\z",RegexOptions.CultureInvariant);
            if(resource.Success)return new("resource",resource.Groups[2].Value.ToLowerInvariant(),Project:resource.Groups[1].Value);
            var scoped=Regex.Match(argument,@"^paperlume://project/([a-z][a-z0-9_-]{0,47})/paper/([a-fA-F0-9]{32})\?page=([1-9][0-9]{0,5})\z",RegexOptions.CultureInvariant);
            if(scoped.Success)return new("paper",scoped.Groups[2].Value.ToLowerInvariant(),int.Parse(scoped.Groups[3].Value),Project:scoped.Groups[1].Value);
            var project=Regex.Match(argument,@"^paperlume://project/([a-z][a-z0-9_-]{0,47})/?\z",RegexOptions.CultureInvariant);
            if(project.Success)return new("project",project.Groups[1].Value);
            var trail=Regex.Match(argument,@"^paperlume://trail/([a-fA-F0-9]{32})/?(?:\?step=([1-9][0-9]?))?\z",RegexOptions.CultureInvariant);
            if(trail.Success)return new("trail",trail.Groups[1].Value.ToLowerInvariant(),trail.Groups[2].Success?int.Parse(trail.Groups[2].Value):0);
            var draft=Regex.Match(argument,@"^paperlume://draft/([a-fA-F0-9]{32})/?(?:\?(?:section=([a-zA-Z0-9_-]{1,72})(?:&(tex=1))?|(tex=1)))?\z",RegexOptions.CultureInvariant);
            if(draft.Success)return new("draft",draft.Groups[1].Value.ToLowerInvariant(),0,draft.Groups[2].Value,draft.Groups[3].Success||draft.Groups[4].Success);
            var m=Regex.Match(argument,@"^paperlume://(?:(home|library|writing|graph|zotero)/?|(paper|collection|record|resource)/([a-f0-9]{32})/?(?:\?page=([1-9][0-9]{0,5}))?)\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
            if(!m.Success)return null;
            if(m.Groups[1].Success)return new(m.Groups[1].Value.ToLowerInvariant());
            var kind=m.Groups[2].Value.ToLowerInvariant();
            if(kind!="paper"&&m.Groups[4].Success)return null;
            return new(kind,m.Groups[3].Value.ToLowerInvariant(),m.Groups[4].Success?int.Parse(m.Groups[4].Value):0);
        }
        // The URI handler cannot import files. Explorer passes an actual local path.
        if(!Path.IsPathFullyQualified(argument)||!char.IsAsciiLetter(argument[0])||argument[1]!=':'||
           argument.AsSpan(2).Contains(':') || argument.Contains('"'))return null;
        var full=Path.GetFullPath(argument);
        if(!File.Exists(full))return null;
        return Path.GetExtension(full).ToLowerInvariant() switch {
            ".pdf"=>new("pdf",full),
            ".tex"=>new("tex",full),
            ".ris" or ".bib" or ".bibtex" or ".csljson" or ".rdf"=>new("bib",full),
            _=>null
        };
    }
}

internal static class SingleInstance
{
    const int MaxPayload=65000;
    internal static async Task<bool> Forward(string name,string[] args)
    {
        try{
            var message=JsonSerializer.SerializeToUtf8Bytes(args);
            if(message.Length>MaxPayload)return false;
            using CancellationTokenSource timeout=new(TimeSpan.FromSeconds(4));
            using NamedPipeClientStream client=new(".",name,PipeDirection.InOut,PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly);
            await client.ConnectAsync(timeout.Token);
            byte[] header=new byte[4];
            BinaryPrimitives.WriteInt32LittleEndian(header,message.Length);
            await client.WriteAsync(header,timeout.Token);
            await client.WriteAsync(message,timeout.Token);
            await client.ReadExactlyAsync(header.AsMemory(0,1),timeout.Token);
            return header[0]==1;
        }catch(Exception){return false;}
    }

    internal static async Task Listen(string name,Action<string[]> onMessage,CancellationToken ct)
    {
        while(!ct.IsCancellationRequested){
            try {
                using NamedPipeServerStream pipe=new(name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(ct);
                using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(3));
                byte[] header=new byte[4];
                await pipe.ReadExactlyAsync(header,timeout.Token);
                int n=BinaryPrimitives.ReadInt32LittleEndian(header);
                if(n is <2 or >MaxPayload)continue;
                byte[] data=new byte[n];
                await pipe.ReadExactlyAsync(data,timeout.Token);
                string[] args=JsonSerializer.Deserialize<string[]>(data)??[];
                if(args.Length is 0 or >32||args.Any(string.IsNullOrEmpty))continue;
                onMessage(args);
                await pipe.WriteAsync(new byte[]{1},timeout.Token);
            }catch(Exception e)when(e is IOException or JsonException or OperationCanceledException or UnauthorizedAccessException) {
                if(ct.IsCancellationRequested)return;
                await Task.Delay(100);
            }
        }
    }
}
