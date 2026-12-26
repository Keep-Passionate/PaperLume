using System.Text.Json;
using System.Text.Json.Nodes;

namespace PaperLume;

public sealed partial class LibraryStore
{
    internal sealed record Hop(string Left,string Right,bool Reverse,JsonObject Edge);
    internal sealed record PathNode(int Depth,int Comparisons,Hop? Previous);

    // Uniform-cost breadth-first search. For ties in distance, prefer the
    // fewest comparisons, then keep stable graph order. Never reverse a stored
    // citation when traversing it backwards to discover a common reference.
    internal static Dictionary<string,PathNode> PathsFrom(HashSet<string> members,IEnumerable<JsonObject> edges,
        string start,string mode,int depth)
    {
        if(mode is not ("forward" or "citations" or "mixed"))throw new ArgumentException("请核对路径类型。");
        if(!members.Contains(start))throw new ArgumentException("起点不在当前文献范围内。");
        Dictionary<string,List<Hop>> lists=new();
        void Add(Hop step){
            if(!lists.TryGetValue(step.Left,out var list))lists[step.Left]=list=[];
            list.Add(step);
        }
        foreach(var edge in edges){
            var left=edge["from"]?.ToString()??"";
            var right=edge["to"]?.ToString()??"";
            var kind=edge["kind"]?.ToString();
            if(left==right||!members.Contains(left)||!members.Contains(right)||edge["origin"]?.ToString()=="candidate")continue;
            if(kind!="cite"&&!(mode=="mixed"&&kind=="compare"))continue;
            Add(new(left,right,false,edge));
            if(mode!="forward")Add(new(right,left,true,edge));
        }
        Dictionary<string,PathNode> seen=new(){{start,new(0,0,null)}};
        List<string> queue=[start];
        for(int level=1;level<=depth&&queue.Count>0;level++){
            List<string> next=[];
            foreach(var left in queue){
                if(!lists.TryGetValue(left,out var choices))continue;
                foreach(var hop in choices){
                    var count=seen[left].Comparisons+(hop.Edge["kind"]?.ToString()=="compare"?1:0);
                    if(seen.TryGetValue(hop.Right,out var prior)){
                        if(prior.Depth<level||prior.Comparisons<=count)continue;
                    }else next.Add(hop.Right);
                    seen[hop.Right]=new(level,count,hop);
                }
            }
            queue=next;
        }
        return seen;
    }

    static object RelationshipPath(Session s,JsonElement a,string scope,bool external)
    {
        var from=Id(a,"from");
        var to=external||a.TryGetProperty("to",out _)?Id(a,"to"):"";
        if(to==from)throw new ArgumentException("起点和终点需要是两篇不同的论文。");
        var mode=Str(a,"mode",16);
        if(mode=="")mode="citations";
        HashSet<string> allowed=scope switch{
            "*" when !external=>s.List("SELECT id FROM papers WHERE deletedAt=''",r=>r.GetString(0)).ToHashSet(),
            "&" when !external=>s.List("""
                SELECT p.id FROM papers p JOIN lab_papers l ON p.id=l.paper
                WHERE p.deletedAt='' GROUP BY p.id HAVING count(*)>1
                """,r=>r.GetString(0)).ToHashSet(),
            _=>PaperIds(s,scope).ToHashSet()
        };
        if(to!=""&&!allowed.Contains(to))throw new ArgumentException("终点不在当前文献范围内。");
        const int depth=8;
        var seen=PathsFrom(allowed,CatalogArray(s,"graph.edges").OfType<JsonObject>(),from,mode,depth);
        if(to=="")return new{from,mode,depth,choices=seen.Where(p=>p.Key!=from)
            .Select(p=>new{id=p.Key,distance=p.Value.Depth,comparisons=p.Value.Comparisons}).ToArray()};
        List<Hop> hops=[];
        var found=seen.TryGetValue(to,out var end);
        if(found){
            string at=to;
            while(seen[at].Previous is {} edge){hops.Add(edge);at=edge.Left;}
            hops.Reverse();
        }
        var guide=CatalogObject(s,"graph.catalog");
        var nodes=found?hops.Select(h=>h.Left).Append(to).ToArray():new[]{from,to};
        var items=nodes.Select(id=>{
            var p=Get(s,id);
            return new{paper=id,p.title,p.year,p.venue,p.hasPdf,code=guide[id]?["code"]?.ToString()??"",link="paperlume://paper/"+id};
        }).ToArray();
        return new{from,to,mode,depth,found,items,distance=end?.Depth,comparisons=end?.Comparisons,steps=hops};
    }
}
