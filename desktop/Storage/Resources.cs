using System.Text.Json;

namespace PaperLume;

public sealed partial class LibraryStore
{
    // These are sources for a paper, not alternative versions of its text.
    // Page numbers and reading progress never touch the primary attachment.
    const string ResourceSchema="""
        CREATE TABLE IF NOT EXISTS paper_resources(
            id TEXT PRIMARY KEY,paper TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL,summary TEXT NOT NULL,
            fingerprint TEXT,pages INTEGER NOT NULL,added TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,
            UNIQUE(paper,url),UNIQUE(fingerprint)
        );
        CREATE INDEX IF NOT EXISTS paper_resource_index ON paper_resources(paper,archived,added DESC);
        """;

    static Paper ResourcePaper(Session s,string id,string project)
    {
        if(project!="")RequirePaper(s,project,id);
        var p=Get(s,id);
        if(p.deletedAt!="")throw new InvalidOperationException("请先恢复这篇论文。");
        return p;
    }

    internal string ResourceCodeUrl(JsonElement a)=>Read(s=>{
        var paper=Id(a,"paper");
        ResourcePaper(s,paper,"");
        return s.List("SELECT url FROM paper_resources WHERE paper=@0 AND id=@1 AND kind='code' AND archived=0",
            r=>r.GetString(0),paper,Id(a,"id")).SingleOrDefault()
            ??throw new InvalidOperationException("请从论文中选择一条有效的代码来源。");
    });

    static object ProjectResources(Session s,JsonElement a,string project)
    {
        var kind=Str(a,"kind",24);
        var query=Str(a,"query",256);
        var catalog=CatalogObject(s,"graph.catalog");
        var matches=query==""?Array.Empty<string>():catalog.Where(kv=>
            kv.Value?["code"]?.ToString().Contains(query,StringComparison.OrdinalIgnoreCase)==true)
            .Select(kv=>kv.Key).ToArray();
        return s.List("""
            SELECT r.id,r.paper,r.kind,r.title,r.url,r.summary,r.pages,r.added,p.title
              FROM lab_papers l JOIN papers p ON p.id=l.paper JOIN paper_resources r ON r.paper=p.id
             WHERE l.project=@0 AND p.deletedAt='' AND r.archived=0 AND (@1='' OR r.kind=@1)
               AND (@2='' OR instr(lower(r.title||' '||r.summary||' '||r.url||' '||p.title),lower(@2))>0
                    OR r.paper IN (SELECT value FROM json_each(@3)))
             ORDER BY r.added DESC,r.id DESC LIMIT @4 OFFSET @5
            """,r=>new{id=r.GetString(0),paper=r.GetString(1),kind=r.GetString(2),title=r.GetString(3),
                url=r.GetString(4),summary=r.GetString(5),pages=r.GetInt32(6),added=r.GetString(7),
                paperTitle=r.GetString(8),link="paperlume://resource/"+r.GetString(0)},
                project,kind,query,JsonText(matches),Limit(a,40,80),Int(a,"offset",0,0));
    }

    static object Resources(Session s,JsonElement a,string project,bool external)
    {
        var id=Id(a,"paper");
        ResourcePaper(s,id,project);
        return s.List("""
            SELECT id,kind,title,url,summary,pages,added,archived,fingerprint
            FROM paper_resources WHERE paper=@0 AND (@1=0 OR archived=0)
            ORDER BY archived ASC,added DESC,id DESC
            """,r=>new{id=r.GetString(0),kind=r.GetString(1),title=r.GetString(2),
                url=r.GetString(3),summary=r.GetString(4),pages=r.GetInt32(5),added=r.GetString(6),
                archived=r.GetBoolean(7),sha256=r.IsDBNull(8)?"":r.GetString(8).ToLowerInvariant(),
                link="paperlume://resource/"+r.GetString(0)},id,external);
    }

    object AddResource(JsonElement a,bool external,string localFile="")
    {
        CheckData(a);
        var paper=Id(a,"paper");
        var project=external?Read(s=>CheckProject(s,a)):"";
        var article=Read(s=>ResourcePaper(s,paper,project));
        if(external&&Read(s=>Replay(s,a,project)) is {} copy)return copy;
        var kind=Need(a,"kind",20);
        if(kind is not ("slides" or "poster" or "appendix" or "code" or "data" or "other"))
            throw new ArgumentException("请选择有效的补充资料类型。");
        string url=PublicLink(a,"url"),title=Need(a,"title",240),summary=Need(a,"summary",2600);
        if(url=="")throw new ArgumentException("请提供可核查的公开来源。");
        var file=Str(a,"file",190);
        var digest=Str(a,"sha256",64);
        if(file!=""&&(!external||digest.Length!=64)||file==""&&digest!="")
            throw new ArgumentException("从收件箱添加文件时需要完整的 SHA-256。");
        if((file!=""||localFile!="")&&kind is "code" or "data")
            throw new ArgumentException("代码仓库与数据集仅保存公开链接。");
        var staged=Path.Combine(_pdfDir,"."+NewId()+".part");
        string? created=null;
        try{
            var incoming=file!=""?StagePaper(file,staged,article.title,digest,true):
                localFile!=""?StageResourceFile(localFile,staged):null;
            return Write<object>(s=>{
                var current=ResourcePaper(s,paper,project);
                if(current.title!=article.title)throw new InvalidOperationException("论文题名已变化，请重新核对。");
                if(external&&Replay(s,a,project) is {} replay)return replay;
                var prior=s.List("SELECT id,fingerprint,pages,archived FROM paper_resources WHERE paper=@0 AND url=@1",
                    r=>new{id=r.GetString(0),hash=r.IsDBNull(1)?"":r.GetString(1),pages=r.GetInt32(2),archived=r.GetBoolean(3)},paper,url).SingleOrDefault();
                if(prior?.archived==true)throw new InvalidOperationException("此来源已经归档，请先在研光中恢复。");
                string id=prior?.id??NewId();
                if(prior==null&&s.Number("SELECT COUNT(*) FROM paper_resources WHERE paper=@0",paper)>=80)
                    throw new ArgumentException("单篇论文最多可以关联 80 份补充资料。");
                bool attached=false;
                if(incoming!=null){
                    var hash=incoming.Fingerprint;
                    if(s.Number("SELECT 1 FROM papers WHERE fingerprint=@0",hash)==1)
                        throw new InvalidOperationException("该文件已经是论文正文，请核对版本。");
                    if(s.Number("SELECT 1 FROM paper_resources WHERE fingerprint=@0 AND id<>@1",hash,id)==1)
                        throw new InvalidOperationException("其他来源已保存相同文件，请沿用已有资料。");
                    if(prior!=null&&prior.hash!=""&&prior.hash!=hash)
                        throw new InvalidOperationException("该来源已有不同的 PDF，未替换文件。");
                    if(prior==null||prior.hash==""||!File.Exists(ManagedPath(id))){
                        var destination=ManagedPath(id);
                        File.Move(staged,destination);
                        created=destination;
                        attached=true;
                    }
                }
                int pages=incoming?.Pages??prior?.pages??0;
                if(prior==null)
                    s.Run("""
                        INSERT INTO paper_resources(id,paper,kind,title,url,summary,fingerprint,pages,added)
                        VALUES(@0,@1,@2,@3,@4,@5,NULLIF(@6,''),@7,@8)
                        """,id,paper,kind,title,url,summary,incoming?.Fingerprint??"",pages,Now());
                else if(attached)
                    s.Run("UPDATE paper_resources SET fingerprint=@0,pages=@1 WHERE id=@2",incoming!.Fingerprint,pages,id);
                var result=new{project,paper,resource=id,duplicate=prior!=null,attached,pages,link="paperlume://resource/"+id};
                return external?Receipt(s,a,project,result):result;
            });
        }catch{
            if(created!=null&&File.Exists(created))File.Delete(created);
            throw;
        }finally{
            if(File.Exists(staged))File.Delete(staged);
        }
    }

    static Incoming StageResourceFile(string source,string staged)
    {
        if(!Path.IsPathFullyQualified(source)||!Path.GetExtension(source).Equals(".pdf",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("请选择本机 PDF。");
        RejectReparse(source);
        if(new FileInfo(source).Length>100L*1024*1024)throw new ArgumentException("补充资料不能超过 100 MB。");
        var hash=CopyAndHash(source,staged);
        using var doc=UglyToad.PdfPig.PdfDocument.Open(staged);
        if(doc.NumberOfPages is <1 or >2000)throw new ArgumentException("请核对 PDF 页数。");
        return new Incoming(hash,doc.NumberOfPages,[]);
    }

    internal object PickedResource(JsonElement a,string source)
    {
        RejectReparse(_pdfDir);
        return AddResource(a,false,source);
    }
}
