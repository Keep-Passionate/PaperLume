using Microsoft.Web.WebView2.Core;
using System.Runtime.InteropServices;

namespace PaperLume;

internal sealed partial class ReaderWindow
{
    // Leave ordinary task switching alone. After a sustained minimize, let
    // the runtime reclaim memory without suspending the message channel,
    // autosave or in-flight translations. Restore the target synchronously.
    void ManageInactiveWindow(CoreWebView2 core)
    {
        var grace = new System.Windows.Forms.Timer { Interval = 15000 };
        bool resting = false;
        void Change(bool low)
        {
            if (closed || IsDisposed || resting == low) return;
            resting = low;
            if (low) Send(new { evt="releasePreviews" });
            try
            {
                core.MemoryUsageTargetLevel = low
                    ? CoreWebView2MemoryUsageTargetLevel.Low
                    : CoreWebView2MemoryUsageTargetLevel.Normal;
            }
            catch (Exception e) when (e is NotImplementedException or NotSupportedException or COMException or InvalidOperationException)
            {
                // The runtime may predate this optional optimization.
            }
        }
        void Check(object? sender, EventArgs args)
        {
            if (closed || IsDisposed) return;
            if (WindowState == FormWindowState.Minimized)
            {
                if (!resting && !grace.Enabled) grace.Start();
            }
            else
            {
                grace.Stop();
                Change(false);
            }
        }
        grace.Tick += (_,_) =>
        {
            grace.Stop();
            if (WindowState == FormWindowState.Minimized) Change(true);
        };
        Resize += Check;
        FormClosed += (_,_) => { Resize -= Check; grace.Dispose(); };
        Check(null,EventArgs.Empty);
    }
}
