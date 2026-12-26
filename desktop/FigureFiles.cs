using System.Drawing.Imaging;
using System.Text.Json;
using System.Runtime.InteropServices;

namespace PaperLume;

internal sealed partial class ReaderWindow
{
    // Clipboard blobs have no filesystem handle. Consume a single bounded
    // transfer in small pieces so WebView never handles a 20 MB JSON message.
    MemoryStream? capture;
    string captureId="";
    async Task<object> ImagePart(JsonElement args,CancellationToken ct)
    {
        var id=Str(args,"id");
        if(id.Length!=32||!Guid.TryParseExact(id,"N",out var _))throw new ArgumentException("无效插图请求。");
        int pos=args.GetProperty("offset").GetInt32();
        if(pos==0){capture?.Dispose();capture=new MemoryStream();captureId=id;}
        var stream=capture;
        if(stream==null||captureId!=id||stream.Length!=pos)throw new ArgumentException("截图传输中断，请重新粘贴。");
        if(args.TryGetProperty("abort",out _)){stream.Dispose();capture=null;return false;}
        try{
            var chunk=args.GetProperty("bytes");
            if(chunk.ValueKind!=JsonValueKind.String||chunk.GetString()!.Length>350000||
               !chunk.TryGetBytesFromBase64(out var part)||part.Length==0||stream.Length+part.Length>Figures.MaxBytes)
                throw new ArgumentException("图片过大或无法读取。");
            stream.Write(part);
            if(!args.GetProperty("last").GetBoolean())return true;
            capture=null;
            stream.Position=0;
            using(stream)return await Task.Run(()=>EncodeFigure(stream,ct),ct);
        }catch{
            if(capture==stream)capture=null;
            stream.Dispose();
            throw;
        }
    }

    async Task<object?> ChooseFigure(string[] files,CancellationToken ct)
    {
        string path;
        if(files.Length==1)path=files[0];
        else if(files.Length==0){
            using OpenFileDialog choose=new(){Title="插入本机图片",Filter="PNG 与 JPEG 图片|*.png;*.jpg;*.jpeg",Multiselect=false};
            if(choose.ShowDialog(this)!=DialogResult.OK)return null;
            path=choose.FileName;
        }else throw new ArgumentException("一次只插入一张图片。");
        return await Task.Run(()=>LoadFigure(path,ct),ct);
    }

    object LoadFigure(string path,CancellationToken ct)
    {
        var file=new FileInfo(path);
        if(file.Extension.ToLowerInvariant() is not (".jpg" or ".jpeg" or ".png")||
           !file.Exists||(file.Attributes&FileAttributes.ReparsePoint)!=0||file.Length is <12 or >Figures.MaxBytes)
           throw new ArgumentException("请选择不超过 16 MB 的本机 PNG 或 JPEG 文件。");
        using var input=file.OpenRead();
        return EncodeFigure(input,ct);
    }

    object EncodeFigure(Stream input,CancellationToken ct)
    {
        if(input.Length is <12 or >Figures.MaxBytes)throw new ArgumentException("请选择不超过 16 MB 的本机图片。");
        Span<byte> signature=stackalloc byte[8];
        input.ReadExactly(signature);
        if(!signature.SequenceEqual(new byte[]{137,80,78,71,13,10,26,10})&&
            !signature[..3].SequenceEqual(new byte[]{255,216,255}))
            throw new ArgumentException("图片格式无效，仅支持 PNG 和 JPEG。");
        input.Position=0;
        using MemoryStream data=new();
        int width,height;
        try{
            ct.ThrowIfCancellationRequested();
            using var image=Image.FromStream(input,false,false);
            if(image.RawFormat.Guid!=ImageFormat.Png.Guid&&image.RawFormat.Guid!=ImageFormat.Jpeg.Guid)
                throw new InvalidDataException();
            if(image.Width>10000||image.Height>10000||(long)image.Width*image.Height>Figures.MaxPixels)
                throw new ArgumentException("图片尺寸过大，单边至多 10000 像素，总计不超过 2000 万像素。");
            if(image.PropertyIdList.Contains(0x0112)&&image.GetPropertyItem(0x0112)?.Value is {Length:>=2} angle){
                var rotation=BitConverter.ToUInt16(angle,0) switch{
                    2=>RotateFlipType.RotateNoneFlipX,3=>RotateFlipType.Rotate180FlipNone,
                    4=>RotateFlipType.Rotate180FlipX,5=>RotateFlipType.Rotate90FlipX,
                    6=>RotateFlipType.Rotate90FlipNone,7=>RotateFlipType.Rotate270FlipX,
                    8=>RotateFlipType.Rotate270FlipNone,_=>RotateFlipType.RotateNoneFlipNone
                };
                if(rotation!=RotateFlipType.RotateNoneFlipNone)image.RotateFlip(rotation);
            }
            ct.ThrowIfCancellationRequested();
            width=image.Width;height=image.Height;
            // Copy only pixels to an independent surface. Do not propagate EXIF,
            // location tags, embedded thumbnails, file names or author fields.
            using var output=new Bitmap(width,height,PixelFormat.Format32bppArgb);
            using(var graphics=Graphics.FromImage(output)){
                graphics.CompositingMode=System.Drawing.Drawing2D.CompositingMode.SourceCopy;
                graphics.DrawImageUnscaled(image,0,0);
            }
            output.Save(data,ImageFormat.Png);
        }catch(Exception e)when(e is ExternalException or OutOfMemoryException or InvalidDataException){
            throw new ArgumentException("图片损坏或过大，无法插入。");
        }
        ct.ThrowIfCancellationRequested();
        var name=Figures.Store(root,data.ToArray());
        return new{name,width,height};
    }
}
