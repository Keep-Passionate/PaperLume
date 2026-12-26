using System.Security.Cryptography;
using System.Text;

namespace PaperLume;

internal sealed class ZoteroCredentials(string root)
{
    static byte[] Entropy(string server)=>Encoding.UTF8.GetBytes("PaperLume/Zotero/v1/"+server);
    string FileFor(string server)=>Path.Combine(root,"private","zotero-"+Convert.ToHexString(SHA256.HashData(Entropy(server)))[..24]+".dpapi");

    internal string Read(string server)
    {
        try{
            var path=FileFor(server);
            if(!File.Exists(path)||new FileInfo(path).Length>16000)return "";
            var value=ProtectedData.Unprotect(File.ReadAllBytes(path),Entropy(server),DataProtectionScope.CurrentUser);
            try{return Encoding.UTF8.GetString(value);}
            finally{CryptographicOperations.ZeroMemory(value);}
        }catch(Exception){return "";}
    }
    internal void Keep(string server,string key)
    {
        var path=FileFor(server);
        if(key.Length==0){File.Delete(path);return;}
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var value=Encoding.UTF8.GetBytes(key);
        try{File.WriteAllBytes(path,ProtectedData.Protect(value,Entropy(server),DataProtectionScope.CurrentUser));}
        finally{CryptographicOperations.ZeroMemory(value);}
    }
}
