namespace PaperLume;

internal sealed partial class ReaderWindow
{
    readonly Queue<LaunchTarget> queued=new();
    readonly Dictionary<string,string> openingFiles=new();

    internal void ReceiveArguments(string[] args)
    {
        if(closed||args.Length==0)return;
        if(args.Length>32 || (args.Length>1 && args.Any(x=>x.StartsWith("paperlume:",StringComparison.OrdinalIgnoreCase))))return;
        foreach(string input in args){
            try{
                var route=LaunchTarget.Parse(input);
                if(route!=null && queued.Count+openingFiles.Count<64)queued.Enqueue(route);
            }catch(Exception e) when(e is ArgumentException or NotSupportedException or IOException){}
        }
        DrainLaunch();
    }

    void DrainLaunch()
    {
        if(!loaded||closed)return;
        while(queued.TryDequeue(out var target)){
            var id=target.Value;
            if(target.Kind is "pdf" or "bib" or "tex"){
                id=Guid.NewGuid().ToString("N");
                openingFiles.Add(id,target.Value);
            }
            Send(new {evt="activation",kind=target.Kind,idValue=id,page=target.Page,section=target.Section,tex=target.Tex,project=target.Project,other=target.Other,otherPage=target.OtherPage});
        }
    }
}
