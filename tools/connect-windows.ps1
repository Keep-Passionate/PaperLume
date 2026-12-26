# Run for the current Windows user. No administrator privileges required.
[CmdletBinding()]
param([string]$Application=(Join-Path $PSScriptRoot '..\app\PaperLume.exe'),[switch]$Remove)
$ErrorActionPreference='Stop'
if(-not $env:WINDIR){throw 'Windows is required.'}
$app=[System.IO.Path]::GetFullPath($Application)
if([IO.Path]::GetFileName($app) -ine 'PaperLume.exe'){throw 'Expected the PaperLume executable.'}
if(!$Remove -and !(Test-Path -LiteralPath $app -PathType Leaf)){throw 'Build the application first.'}
$classes='HKCU:\Software\Classes'
$command='"'+$app+'" "%1"'
$icon='"'+$app+'",0'
$label='研光 PaperLume'
$desktop=[Environment]::GetFolderPath('DesktopDirectory')
$path=Join-Path $desktop ($label+'.lnk')
$types=@('.pdf','.bib','.bibtex','.ris','.rdf','.csljson','.tex')
$roots=@('paperlume','Applications\PaperLume.exe','PaperLume.Document')
$roots+=@($types | ForEach-Object { 'SystemFileAssociations\'+$_+'\shell\PaperLume' })
$handler='Software\Classes\'
function Set-ClassValue([string]$Subkey,[string]$Name,[string]$Value,[bool]$EmptyBytes=$false){
 $key=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($handler+$Subkey)
 try{
   if($EmptyBytes){$key.SetValue($Name,[byte[]]@(),[Microsoft.Win32.RegistryValueKind]::None)}
   else{$key.SetValue($Name,$Value,[Microsoft.Win32.RegistryValueKind]::String)}
 }finally{$key.Dispose()}
}
function Get-Target([string]$Subkey){
 $key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($handler+$Subkey)
 if($key){try{return $key.GetValue('PaperLumeOwner','')}finally{$key.Dispose()}}
 return $null
}
$wsh=New-Object -ComObject WScript.Shell
if(Test-Path -LiteralPath $path){
 $old=$wsh.CreateShortcut($path)
 if($old.TargetPath -ine $app){throw 'An unrelated shortcut already uses this name.'}
}
foreach($root in $roots){
 $target=Get-Target $root
 if($null -ne $target -and $target -ine $app){throw "This class is already registered by a different installation: $root"}
}
if($Remove){
 foreach($root in $roots){
  if((Get-Target $root) -ieq $app){
   if($root -eq 'PaperLume.Document'){
    foreach($ext in $types){
     $key=Join-Path $classes ($ext+'\OpenWithProgids')
     if(Test-Path -LiteralPath $key){Remove-ItemProperty -LiteralPath $key -Name 'PaperLume.Document' -ErrorAction SilentlyContinue}
    }
   }
   # Only the fixed, owner-checked classes from this application are removed.
   [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($handler+$root,$false)
  }
 }
 if(Test-Path -LiteralPath $path){Remove-Item -LiteralPath $path}
 Write-Output 'PaperLume integration removed. All documents were retained.'
}else{
 foreach($root in $roots){Set-ClassValue $root 'PaperLumeOwner' $app}
 Set-ClassValue 'paperlume' '' 'URL:PaperLume'
 Set-ClassValue 'paperlume' 'URL Protocol' ''
 Set-ClassValue 'paperlume\DefaultIcon' '' $icon
 Set-ClassValue 'paperlume\shell\open\command' '' $command
 Set-ClassValue 'Applications\PaperLume.exe' 'FriendlyAppName' $label
 Set-ClassValue 'Applications\PaperLume.exe\shell\open\command' '' $command
 Set-ClassValue 'PaperLume.Document' '' 'PaperLume research document'
 Set-ClassValue 'PaperLume.Document' 'FriendlyTypeName' '研光文献'
 Set-ClassValue 'PaperLume.Document\DefaultIcon' '' $icon
 Set-ClassValue 'PaperLume.Document\shell\open\command' '' $command
 foreach($ext in $types){
  Set-ClassValue 'Applications\PaperLume.exe\SupportedTypes' $ext ''
  Set-ClassValue ($ext+'\OpenWithProgids') 'PaperLume.Document' '' $true
  $verb='SystemFileAssociations\'+$ext+'\shell\PaperLume'
  Set-ClassValue $verb '' '用研光 PaperLume 打开'
  Set-ClassValue $verb 'Icon' $icon
  Set-ClassValue $verb 'MultiSelectModel' 'Document'
  Set-ClassValue ($verb+'\command') '' $command
 }
 $lnk=$wsh.CreateShortcut($path)
 $lnk.TargetPath=$app
 $lnk.WorkingDirectory=[IO.Path]::GetDirectoryName($app)
 $lnk.Arguments=''
 $lnk.IconLocation=$app+',0'
 $lnk.WindowStyle=1
 $lnk.Description='研光 PaperLume · 本地文献库、双语阅读与论文写作'
 $lnk.Save()
 if($wsh.CreateShortcut($path).TargetPath -ine $app){throw 'Shortcut verification failed.'}
 Write-Output 'Desktop shortcut, Open With verbs and paperlume: links registered for this account. Defaults were not changed.'
}

if(-not ('PaperLume.ShellNotify' -as [type])){
 Add-Type -Namespace PaperLume -Name ShellNotify -MemberDefinition @"
  [System.Runtime.InteropServices.DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int id, uint flags, System.IntPtr left, System.IntPtr right);
"@
}
[PaperLume.ShellNotify]::SHChangeNotify(0x08000000,0,[IntPtr]::Zero,[IntPtr]::Zero)
