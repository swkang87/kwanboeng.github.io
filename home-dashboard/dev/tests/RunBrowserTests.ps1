# home-dashboard v1.0.0 | 지정한 로컬 HTTP 페이지를 실제 WebView2로 검증한다. 회사 ERP에는 연결하지 않는다.
param([string]$Url='http://127.0.0.1:18765/index.html',[string]$SdkPath='',[string]$OutputDirectory='', [switch]$ServeLocal)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!$SdkPath){$SdkPath=Join-Path (Split-Path $root -Parent) 'GwanboCad_v550\sdk\webview2'}
$sdk=[IO.Path]::GetFullPath($SdkPath)
if(!(Test-Path -LiteralPath (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'))){throw 'Specify the WebView2 SDK directory using -SdkPath.'}
$bin=Join-Path $PSScriptRoot 'runner-bin';[void][IO.Directory]::CreateDirectory($bin)
Copy-Item -LiteralPath (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'),(Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'),(Join-Path $sdk 'build\native\x64\WebView2Loader.dll') -Destination $bin -Force
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$references=@('System.Core.dll','System.Web.Extensions.dll','System.Drawing.dll','System.Windows.Forms.dll',(Join-Path $bin 'Microsoft.Web.WebView2.Core.dll'),(Join-Path $bin 'Microsoft.Web.WebView2.WinForms.dll'))|ForEach-Object {'/r:'+$_}
$exe=Join-Path $bin 'DashboardBrowserTests.exe'
& $compiler /nologo /platform:x64 ('/out:'+$exe) @references (Join-Path $PSScriptRoot 'DashboardBrowserTests.cs')
if($LASTEXITCODE -ne 0){throw 'Browser test compilation failed.'}
if(!$OutputDirectory){$OutputDirectory=Join-Path $PSScriptRoot ('browser-'+[guid]::NewGuid().ToString('N').Substring(0,8))}
$output=[IO.Path]::GetFullPath($OutputDirectory)
$server=$null
try {
    if($ServeLocal){
        $uri=[Uri]$Url
        if(!$uri.IsLoopback -or $uri.Scheme -ne 'http'){throw 'ServeLocal requires a loopback HTTP URL.'}
        $python=(Get-Command python -ErrorAction Stop).Source
        $server=Start-Process -FilePath $python -ArgumentList @('-m','http.server',[string]$uri.Port,'--bind','127.0.0.1') -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $bin 'http-out.log') -RedirectStandardError (Join-Path $bin 'http-error.log')
        $ready=$false
        for($attempt=0;$attempt -lt 30;$attempt++){
            Start-Sleep -Milliseconds 100
            $server.Refresh()
            if($server.HasExited){throw 'The owned local HTTP server stopped before testing.'}
            try {$ready=(Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200}catch{}
            if($ready){break}
        }
        if(!$ready){throw 'The owned local HTTP server did not become ready.'}
    }
    & $exe $Url $output (Join-Path $PSScriptRoot 'dashboard-checks.js')
    if($LASTEXITCODE -ne 0){throw ('Browser test failed. Result folder: '+[IO.Path]::GetFileName($output))}
} finally {
    if($server){$server.Refresh();if(!$server.HasExited){$server.Kill();$server.WaitForExit()};$server.Dispose()}
}
$result=Get-Content -LiteralPath (Join-Path $output 'results.json') -Raw -Encoding UTF8 | ConvertFrom-Json
[pscustomobject]@{passed=$result.passed;hostChecks=$result.hostChecks;browserChecks=$result.functional.checks;scenarios=$result.cases.Count;resultFolder=[IO.Path]::GetFileName($output)} | ConvertTo-Json
