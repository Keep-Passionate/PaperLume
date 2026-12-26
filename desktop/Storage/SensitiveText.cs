using System.Text.RegularExpressions;

namespace PaperLume;

// Best-effort screening for accidentally pasted credentials, in addition to
// separating the OS credential store from all documents and repository reads.
internal static class SensitiveText
{
    static readonly Regex Credential = new(
        @"sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{18,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:AKIA|ASIA)[0-9A-Z]{16}|(?:https?|ssh)://[^\s/]+:[^\s/]+@|Bearer\s+\S{16,}|(?:api[_-]?key|password|client[_-]?secret|access[_-]?token|auth[_-]?token)[\\'""\s]*[=:]\s*[\\'""\s]*[^\s'""\\,;]{10,}",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    internal static bool Detected(string text) => Credential.IsMatch(text);
}
