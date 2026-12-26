using System.Text.RegularExpressions;
using System.Globalization;

namespace PaperLume;

internal sealed partial class LocalTex
{
    // Pass only the article's line numbers and page fractions to the WebView.
    // The raw sidecar also contains local paths and never leaves the staging directory.
    internal readonly record struct Spot(int Page,int Line,double X,double Y,double W,double H);
    internal readonly record struct ProofIssue(int Line,string Label);
    const int ProofLimit=8500;
    const double UnitsPerMm=65536d*72.27d/25.4d;
    static readonly Regex SyncBox=new(@"^\((\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+):(-?\d+),(-?\d+),(-?\d+)$",RegexOptions.CultureInvariant);
    static int Number(ReadOnlySpan<char> text)=>int.TryParse(text,NumberStyles.Integer,CultureInfo.InvariantCulture,out var n)?n:0;

    sealed class LineBox(int page,int row,double x,double y,double w,double h)
    {
        public Dictionary<int,int>? Hints;
        public Spot Position=new(page,row,x,y,w,h);
        public void Hint(int line){
            Hints??=[];
            Hints[line]=Hints.GetValueOrDefault(line)+1;
        }
        public int Best(){
            if(Hints==null)return Position.Line;
            int line=Position.Line,score=0;
            foreach(var item in Hints)if(item.Value>score){line=item.Key;score=item.Value;}
            return line;
        }
    }

    // This is a best-effort map of horizontal lines for our two fixed A4 templates.
    // Unsupported formats and unusually large sidecars leave the PDF usable.
    internal static Spot[] ProofPositions(string file,string body,CancellationToken cancel)
    {
        try{
            var info=new FileInfo(file);
            if(!info.Exists||info.Length is <8 or >24*1024*1024)return [];
            int source=0,page=0,unit=1,count=0;
            double sheetX=210*UnitsPerMm,sheetY=297*UnitsPerMm;
            var lines=body.ReplaceLineEndings("\n").Split('\n');
            var spots=new List<Spot>();
            var stack=new Stack<LineBox?>();
            bool Valid(int line)=>line>0&&line<=lines.Length&&!string.IsNullOrWhiteSpace(lines[line-1])&&!lines[line-1].AsSpan().TrimStart().StartsWith("%");
            foreach(var raw in File.ReadLines(file)){
                if((count++&2047)==0)cancel.ThrowIfCancellationRequested();
                if(spots.Count>=ProofLimit)break;
                if(raw.Length==0||raw.Length>4096)continue;
                if(raw[0]=='{'){page=Number(raw.AsSpan(1));stack.Clear();continue;}
                if(raw[0]=='}'){page=0;stack.Clear();continue;}
                if(page==0){
                    if(raw.StartsWith("Input:",StringComparison.Ordinal)&&source==0){
                        var colon=raw.IndexOf(':',6);
                        if(colon>6&&string.Equals(Path.GetFileName(raw[(colon+1)..]),"main.tex",StringComparison.OrdinalIgnoreCase))
                            source=Number(raw.AsSpan(6,colon-6));
                    }else if(raw.StartsWith("Unit:",StringComparison.Ordinal)){
                        unit=Number(raw.AsSpan(5));if(unit is <=0 or >65536)return [];
                    }else if(raw.StartsWith("Magnification:",StringComparison.Ordinal)&&Number(raw.AsSpan(14))!=1000)return [];
                    else if((raw.StartsWith("X Offset:",StringComparison.Ordinal)||raw.StartsWith("Y Offset:",StringComparison.Ordinal))&&Number(raw.AsSpan(9))!=0)return [];
                    continue;
                }
                if(source<=0)return [];
                if(raw[0]=='('){
                    stack.Push(null);
                    if(stack.Count>256)return [];
                    var m=SyncBox.Match(raw);
                    if(!m.Success||Number(m.Groups[1].ValueSpan)!=source)continue;
                    int row=Number(m.Groups[2].ValueSpan)-Header;
                    double mm(int i)=>Number(m.Groups[i].ValueSpan)*(double)unit;
                    double X=mm(3),Y=mm(4),W=mm(5),H=mm(6),D=Math.Max(0,mm(7));
                    if(H<2.4*65536||H+D>46*65536||W<5*65536||X<0||Y<=0||X>=sheetX||Y>=sheetY)continue;
                    double x=X/sheetX,y=Math.Max(0,(Y-H-65536)/sheetY);
                    stack.Pop();
                    stack.Push(new LineBox(page,row,Math.Round(x,6),Math.Round(y,6),Math.Round(Math.Min(1-x,W/sheetX),6),Math.Round(Math.Min(1-y,(H+D+2*65536)/sheetY),6)));
                }else if(raw[0]==')'){
                    if(!stack.TryPop(out var box)||box==null)continue;
                    int chosen=box.Best();
                    if(!Valid(chosen)&&Valid(chosen-1))chosen--;
                    if(!Valid(chosen))continue;
                    var spot=box.Position with{Line=chosen};
                    if(stack.TryPeek(out var outer)&&outer!=null&&outer.Position.Page==spot.Page&&Math.Abs(outer.Position.Y-spot.Y)<.005){
                        outer.Hint(chosen);
                        if(spot.W<.05)continue;
                    }
                    spots.Add(spot);
                }else if(raw[0] is 'g' or 'x' or 'k' or 'h' or 'r'){
                    if(!stack.TryPeek(out var box)||box==null)continue;
                    int comma=raw.IndexOf(','),colon=raw.IndexOf(':');
                    if(comma<=1||colon<=comma+1||Number(raw.AsSpan(1,comma-1))!=source)continue;
                    var token=raw.AsSpan(comma+1,colon-comma-1);
                    int next=token.IndexOf(',');
                    int line=Number(next<0?token:token[..next])-Header;
                    if(Valid(line))box.Hint(line);
                }
            }
            return spots.ToArray();
        }catch(Exception e)when(e is IOException or UnauthorizedAccessException or ArgumentException or OverflowException){
            return [];
        }
    }
    internal static ProofIssue[] LineWarnings(string log){
        var result=new List<ProofIssue>();
        foreach(Match m in Regex.Matches(log,@"Overfull \\([hv])box \(([0-9.]+)pt too (?:wide|high)\)[^\r\n]*?lines? (\d+)")){
            int line=Number(m.Groups[3].ValueSpan)-Header;
            if(line<1||result.Any(p=>p.Line==line))continue;
            var axis=m.Groups[1].Value=="h"?"宽度":"高度";
            if(!double.TryParse(m.Groups[2].ValueSpan,CultureInfo.InvariantCulture,out var size))continue;
            result.Add(new ProofIssue(line,$"{axis}超出版心约 {size:0.##} pt"));
            if(result.Count>=100)break;
        }
        return result.ToArray();
    }
}
