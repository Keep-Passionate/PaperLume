using System.Drawing.Drawing2D;

namespace PaperLume;

// Native, keyboard-accessible controls respond before the web renderer is ready.
// No timer, PDF parsing, disk I/O or image decoder runs in this control.
internal sealed class OpeningScreen : Control
{
    static readonly Color Ink=Color.FromArgb(10,11,13), Paper=Color.FromArgb(249,248,245);
    static readonly Color Midnight=Color.FromArgb(36,38,42),Mist=Color.FromArgb(232,230,224);
    static readonly string[] Commands=["resumePaper","resumeDraft","library"];
    static readonly string[] Labels=["继续阅读","接着写","文献库"];
    readonly Button[] buttons=new Button[3];
    readonly Button minimize=new(){Text="—",AccessibleName="最小化"};
    readonly Button close=new(){Text="×",AccessibleName="关闭"};
    string project="";
    bool light;
    int selection=-1;
    public string Choice=>selection<0?"":Commands[selection];
    internal event Action? RequestClose,RequestMinimize,StartDrag;

    public OpeningScreen()
    {
        SetStyle(ControlStyles.ResizeRedraw|ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);
        BackColor=Ink;
        TabStop=false;
        SuspendLayout();
        for(int i=0;i<3;i++){
            int k=i;
            var button=buttons[i]=new Button{Text=Labels[i],TabIndex=i,AccessibleName=Labels[i]};
            button.Click+=(_,_)=>Choose(k);
            Controls.Add(button);
        }
        minimize.Click+=(_,_)=>RequestMinimize?.Invoke();
        close.Click+=(_,_)=>RequestClose?.Invoke();
        Controls.AddRange([minimize,close]);
        foreach(Button b in Controls){
            b.UseVisualStyleBackColor=false;
            b.FlatStyle=FlatStyle.Flat;
            b.FlatAppearance.BorderSize=0;
            b.Cursor=Cursors.Hand;
        }
        Project("",false);
        ResumeLayout();
    }

    internal void Project(string title,bool bright)
    {
        project=title;
        light=bright;
        BackColor=light?Paper:Ink;
        ForeColor=light?Ink:Paper;
        UpdateButtons();
        Invalidate();
    }

    void UpdateButtons()
    {
        var hover=light?Mist:Midnight;
        for(int i=0;i<buttons.Length;i++){
            var b=buttons[i];
            b.ForeColor=selection==i?BackColor:ForeColor;
            b.BackColor=selection==i?ForeColor:hover;
            b.FlatAppearance.MouseOverBackColor=selection==i?ForeColor:
                light?Color.FromArgb(221,218,209):Color.FromArgb(53,56,61);
            b.AccessibleDescription=selection==i?"已选择，再次点击取消":"启动后直接进入";
        }
        minimize.BackColor=close.BackColor=BackColor;
        minimize.ForeColor=close.ForeColor=ForeColor;
        minimize.FlatAppearance.MouseOverBackColor=hover;
        close.FlatAppearance.MouseOverBackColor=light?Color.MistyRose:Color.FromArgb(120,36,50);
    }

    internal void Choose(int index)
    {
        if((uint)index>=3)return;
        selection=index==selection?-1:index;
        UpdateButtons();
        Invalidate();
    }

    protected override bool ProcessCmdKey(ref Message msg,Keys keyData)
    {
        if(keyData>=Keys.D1&&keyData<=Keys.D3){Choose((int)keyData-(int)Keys.D1);return true;}
        if(keyData==Keys.Escape&&selection>=0){Choose(selection);return true;}
        return base.ProcessCmdKey(ref msg,keyData);
    }

    int Px(int n)=>(int)Math.Round(n*DeviceDpi/96.0);
    int Middle=>ClientSize.Height/2-Px(20);

    protected override void OnLayout(LayoutEventArgs levent)
    {
        base.OnLayout(levent);
        if(buttons==null||buttons[2]==null)return;
        int width=ClientSize.Width;
        int gap=Px(9),w=Math.Max(1,Math.Min(Px(123),(width-4*gap)/3));
        int start=(width-3*w-2*gap)/2;
        for(int i=0;i<3;i++)buttons[i].SetBounds(start+i*(w+gap),Middle+Px(72),w,Px(39));
        int n=Px(46);
        minimize.SetBounds(width-2*n,0,n,Px(34));
        close.SetBounds(width-n,0,n,Px(34));
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if(e.Button==MouseButtons.Left&&e.Y<Px(58))StartDrag?.Invoke();
        base.OnMouseDown(e);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g=e.Graphics;
        int mid=Middle;
        float scale=DeviceDpi/96f;
        var accent=light?Color.FromArgb(142,102,49):Color.FromArgb(241,205,151);
        var muted=light?Color.FromArgb(92,92,86):Color.FromArgb(165,172,183);
        var state=g.Save();
        g.SmoothingMode=SmoothingMode.AntiAlias;
        g.TranslateTransform(ClientSize.Width/2f,mid-Px(32));
        g.ScaleTransform(scale,scale);
        // The same star and two open pages as the workspace mark.
        using(var mark=new GraphicsPath()){
            mark.AddBezier(0,-39,-1,-27,-5,-22,-18,-20);
            mark.AddBezier(-18,-20,-5,-18,-1,-14,0,0);
            mark.AddBezier(0,0,1,-14,5,-18,18,-20);
            mark.AddBezier(18,-20,5,-22,1,-27,0,-39);
            using var fill=new SolidBrush(accent);
            g.FillPath(fill,mark);
        }
        using(var page=new Pen(ForeColor,2.3f){StartCap=LineCap.Round,EndCap=LineCap.Round}){
            for(int side=-1;side<=1;side+=2){
                g.DrawBezier(page,side*24,-18,side*24,1,side*6,-6,0,13);
                g.DrawBezier(page,side*26,-8,side*26,9,side*10,2,0,18);
            }
        }
        // Static contour lines keep the first frame cheap on battery.
        for(int side=-1;side<=1;side+=2){
            for(int i=0;i<13;i++){
                using var line=new Pen(Color.FromArgb(10+i*2,muted),.8f);
                g.DrawBezier(line,side*45,-13,side*163,-52+i*6,side*158,12-i*3,side*(225+i*5),-16);
            }
            using var dot=new SolidBrush(accent);
            g.FillEllipse(dot,side*192-2,-19,4,4);
        }
        g.Restore(state);
        void Line(string text,string family,float size,int top,int height,Color color,FontStyle style=FontStyle.Regular)
        {
            using var font=new Font(family,size*scale,style,GraphicsUnit.Pixel);
            var box=new Rectangle(Px(18),mid+Px(top),Math.Max(0,ClientSize.Width-Px(36)),Px(height));
            TextRenderer.DrawText(g,text,font,box,color,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|
                TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix);
        }
        Line("研光   PaperLume","Georgia",29,-4,45,ForeColor,FontStyle.Bold);
        Line(project==""?"正在打开本地书库":project+"    ·    本地工作台","Microsoft YaHei UI",14,36,22,muted);
        if(selection>=0)Line("准备就绪后"+Labels[selection]+"    ·    Esc 取消","Microsoft YaHei UI",12,124,22,muted);
        base.OnPaint(e);
    }
}
