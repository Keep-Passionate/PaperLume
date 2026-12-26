using System.Text.Json;

namespace PaperLume;

internal sealed partial class ReaderWindow
{
    sealed record FirstView(string Scene,string Source,string Title,bool Light);

    Task<FirstView>? staged;
    bool refreshOnReady;

#if DEBUG
    long sceneAt,openingAt;
#endif

    // Precompute the data and serialize it off the window thread while the
    // browser starts. No database dumps or generated JavaScript on disk.
    Task<FirstView> PrepareFirstView()=>Task.Run(async()=>{
        var store=await opening.ConfigureAwait(false);
        var page=store.ReadOpeningPage();
        var source=keyStore.Source();
        var json=JsonSerializer.Serialize(page.Scene,Json);
#if DEBUG
        sceneAt=startup.ElapsedMilliseconds;
#endif
        return new FirstView(json,source,page.Title,page.Light);
    });

    async Task ShowProject(Task<FirstView> next)
    {
        try{
            var page=await next;
            if(closed||loaded||welcome.IsDisposed||next!=staged)return;
            welcome.Project(page.Title,page.Light);
            view.DefaultBackgroundColor=welcome.BackColor;
#if DEBUG
            if(testWindow&&int.TryParse(Environment.GetEnvironmentVariable("PAPERLUME_TEST_WELCOME"),out int button)
                &&button is >=0 and <=3){
                if(button!=0)((Button)welcome.Controls[button-1]).PerformClick();
                using var image=new Bitmap(welcome.ClientSize.Width,welcome.ClientSize.Height);
                welcome.DrawToBitmap(image,welcome.ClientRectangle);
                image.Save(Path.Combine(root,"welcome.png"),System.Drawing.Imaging.ImageFormat.Png);
            }
#endif
        }catch(Exception){
            // The normal opening request below reports a failed read.
        }
    }

    async Task OpenFrame(string id)
    {
        if(refreshOnReady){
            refreshOnReady=false;
            staged=null;
        }
        var job=staged??PrepareFirstView();
        staged=null;
        var page=await job;
        if(closed||IsDisposed)return;
        var info=JsonSerializer.Serialize(new{root,keyAvailable=page.Source!="none",keySource=page.Source,
            maximized=WindowState==FormWindowState.Maximized,version=Application.ProductVersion.Split('+')[0]},Json);
        // The source URL has already been checked in Receive. Every dynamic
        // component below is independently encoded by System.Text.Json.
        var payload="{\"id\":"+JsonSerializer.Serialize(id)+",\"result\":{\"scene\":"+page.Scene+",\"info\":"+info+"}}";
#if DEBUG
        openingAt=startup.ElapsedMilliseconds;
#endif
        view.CoreWebView2.PostWebMessageAsJson(payload);
    }

    void ShowWorkspace()
    {
        var choice=welcome.Choice;
        loaded=true;
        welcome.Dispose();
        view.Focus();
        if(refreshOnReady){
            refreshOnReady=false;
            WorkspaceChanged();
        }
        // A file, deep link or second launch always wins over a quick action.
        if(queued.Count==0 && choice is "resumePaper" or "resumeDraft" or "library")
            Send(new{evt="activation",kind=choice,idValue="",page=0});
        DrainLaunch();
    }
}
