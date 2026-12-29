// home-dashboard v1.0.0 | 실제 React/Babel을 화면 밖 WebView에서 검증하고 사용자 창·포커스를 변경하지 않는다.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class DashboardBrowserTests : Form
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    readonly WebView2 web=new WebView2{Dock=DockStyle.Fill};
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=32*1024*1024};
    readonly string url,output,checksFile;
    readonly HashSet<string> allowed=new HashSet<string>(StringComparer.Ordinal){"https://unpkg.com/react@18.3.1/umd/react.production.min.js","https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js","https://unpkg.com/@babel/standalone@7.26.10/babel.min.js"};
    readonly List<string> blocked=new List<string>();
    readonly List<object> cases=new List<object>();
    readonly Uri origin;
    int checks,focusHits;
    internal int ExitCode=1;
    DashboardBrowserTests(string url,string output,string checksFile)
    {
        this.url=url;this.output=output;this.checksFile=checksFile;origin=new Uri(url);
        if(!origin.IsLoopback||origin.Scheme!="http")throw new ArgumentException("로컬 HTTP 시험 서버만 허용합니다.");
        Opacity=0;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;AutoScaleMode=AutoScaleMode.None;Location=new Point(-24000,-24000);ClientSize=new Size(1400,1100);FormBorderStyle=FormBorderStyle.None;
        Controls.Add(web);Shown+=async delegate{await Run();};
    }
    protected override bool ShowWithoutActivation{get{return true;}}
    protected override CreateParams CreateParams{get{var p=base.CreateParams;p.ExStyle|=0x08000000|0x80;return p;}}
    void Check(bool value,string why){checks++;if(!value)throw new Exception(why);}
    void FocusCheck(){IntPtr foreground=GetForegroundWindow();if(foreground==Handle||foreground==web.Handle)focusHits++;Check(focusHits==0,"시험 창이 사용자 키보드 포커스를 가져갔습니다.");foreach(var screen in Screen.AllScreens)Check(!Bounds.IntersectsWith(screen.Bounds),"시험 창이 실제 화면에 나타났습니다.");}
    async Task<string> Script(string code){return await web.CoreWebView2.ExecuteScriptAsync(code);}
    async Task Wait(string expression,int milliseconds)
    {
        int attempts=Math.Max(1,milliseconds/100);for(int i=0;i<attempts;i++){if(await Script("Boolean("+expression+")")=="true")return;await Task.Delay(100);}throw new TimeoutException("브라우저 검사 대기 초과: "+expression);
    }
    async Task<object> RunPromise(string expression,int milliseconds)
    {
        await Script("window.__hdRunnerResult=null;Promise.resolve().then(function(){return "+expression+";}).then(function(value){window.__hdRunnerResult={ok:true,data:value};},function(error){window.__hdRunnerResult={ok:false,error:String(error),stack:error&&error.stack};});");
        await Wait("window.__hdRunnerResult!==null",milliseconds);var result=json.Deserialize<Dictionary<string,object>>(await Script("window.__hdRunnerResult"));
        Check(Convert.ToBoolean(result["ok"]),"브라우저 검사 실패: "+json.Serialize(result));return result["data"];
    }
    async Task CapturePage(string filename)
    {
        var metrics=json.Deserialize<Dictionary<string,object>>(await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Page.getLayoutMetrics","{}"));
        var size=(Dictionary<string,object>)metrics["cssContentSize"];double height=Math.Min(12000,Math.Max(1100,Convert.ToDouble(size["height"])));
        var capture=new{format="png",captureBeyondViewport=true,fromSurface=true,clip=new{x=0,y=0,width=ClientSize.Width,height=height,scale=1}};
        var result=json.Deserialize<Dictionary<string,object>>(await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Page.captureScreenshot",json.Serialize(capture)));
        File.WriteAllBytes(Path.Combine(output,filename),Convert.FromBase64String((string)result["data"]));
    }
    async Task Run()
    {
        object flow=null;string errors="[]",warnings="[]";Exception failure=null;
        try{
            var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(output,"profile"),new CoreWebView2EnvironmentOptions("--disable-features=msSmartScreenProtection --disable-background-networking"));
            await web.EnsureCoreWebView2Async(environment);web.CoreWebView2.Settings.AreDefaultScriptDialogsEnabled=false;
            web.CoreWebView2.NewWindowRequested+=delegate(object sender,CoreWebView2NewWindowRequestedEventArgs e){e.Handled=true;};
            web.CoreWebView2.NavigationStarting+=delegate(object sender,CoreWebView2NavigationStartingEventArgs e){Uri next;if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out next)||next.GetLeftPart(UriPartial.Authority)!=origin.GetLeftPart(UriPartial.Authority))e.Cancel=true;};
            web.CoreWebView2.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            web.CoreWebView2.WebResourceRequested+=delegate(object sender,CoreWebView2WebResourceRequestedEventArgs e){
                Uri request;bool local=Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out request)&&request.GetLeftPart(UriPartial.Authority)==origin.GetLeftPart(UriPartial.Authority);
                if(!local&&!allowed.Contains(e.Request.Uri)&&!e.Request.Uri.StartsWith("data:",StringComparison.Ordinal)&&!e.Request.Uri.StartsWith("blob:",StringComparison.Ordinal)){
                    blocked.Add(e.Request.Uri);e.Response=environment.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"QA boundary","Content-Type: text/plain");
                }
            };
            await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("window.__hdConsoleErrors=[];window.__hdConsoleWarnings=[];window.__hdXss=0;addEventListener('error',function(e){__hdConsoleErrors.push(e.message||'Resource error');});addEventListener('unhandledrejection',function(e){__hdConsoleErrors.push(String(e.reason));});(function(){var error=console.error,warn=console.warn;console.error=function(){__hdConsoleErrors.push(Array.prototype.join.call(arguments,' '));return error.apply(console,arguments);};console.warn=function(){__hdConsoleWarnings.push(Array.prototype.join.call(arguments,' '));return warn.apply(console,arguments);};})();");
            var navigation=new TaskCompletionSource<bool>();string navigationStatus="";web.CoreWebView2.NavigationCompleted+=delegate(object sender,CoreWebView2NavigationCompletedEventArgs e){navigationStatus=e.WebErrorStatus.ToString();navigation.TrySetResult(e.IsSuccess);};
            web.CoreWebView2.Navigate(url);Check(await navigation.Task,"로컬 시험 페이지를 열지 못했습니다: "+navigationStatus);
            await Wait("typeof window.HomeDashboard==='function'&&window.HomeData&&window.React&&window.ReactDOM&&window.Babel",60000);
            await Script(File.ReadAllText(checksFile,Encoding.UTF8));FocusCheck();
            foreach(int width in new[]{1400,1024,390})foreach(string theme in new[]{"light","dark"}){
                ClientSize=new Size(width,1100);web.ZoomFactor=1;
                await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",json.Serialize(new{width=width,height=1100,deviceScaleFactor=1,mobile=false}));
                object result=await RunPromise("window.__hdQa.renderCase("+width+","+json.Serialize(theme)+")",20000);cases.Add(result);FocusCheck();
                await CapturePage("dashboard-"+width+"-"+theme+".png");Console.WriteLine("Rendered "+width+" "+theme);
            }
            ClientSize=new Size(1400,1100);await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",json.Serialize(new{width=1400,height=1100,deviceScaleFactor=1,mobile=false}));
            flow=await RunPromise("window.__hdQa.runFunctional()",180000);FocusCheck();
            errors=await Script("window.__hdConsoleErrors");warnings=await Script("window.__hdConsoleWarnings");Check(errors=="[]","브라우저 콘솔 오류: "+errors);Check(blocked.Count==0,"허용되지 않은 외부 요청: "+String.Join(", ",blocked));
            ExitCode=0;File.WriteAllText(Path.Combine(output,"results.json"),json.Serialize(new{passed=true,hostChecks=checks,cases=cases,functional=flow,consoleErrors=json.DeserializeObject(errors),consoleWarnings=json.DeserializeObject(warnings),blockedRequests=blocked,ownForegroundActivations=focusHits,actualMouseMoves=0,erpDatabaseAccesses=0,allowedExternalScripts=allowed.ToArray()}),new UTF8Encoding(false));
        }catch(Exception ex){failure=ex;}
        if(failure!=null){
            object partial=null;
            try{if(web.CoreWebView2!=null){errors=await Script("window.__hdConsoleErrors||[]");warnings=await Script("window.__hdConsoleWarnings||[]");partial=json.DeserializeObject(await Script("window.__hdQaResults||[]"));await CapturePage("failure.png");}}catch{}
            File.WriteAllText(Path.Combine(output,"results.json"),json.Serialize(new{passed=false,error=failure.ToString(),hostChecks=checks,cases=cases,functional=flow,partial=partial,consoleErrors=json.DeserializeObject(errors),consoleWarnings=json.DeserializeObject(warnings),blockedRequests=blocked,ownForegroundActivations=focusHits}),new UTF8Encoding(false));
        }
        web.Dispose();Close();
    }
    [STAThread] static int Main(string[] args)
    {
        string output=Path.GetFullPath(args[1]),script=Path.GetFullPath(args[2]);if(Directory.Exists(output))throw new ArgumentException("새 시험 출력 폴더를 지정하세요.");Directory.CreateDirectory(output);
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        using(var window=new DashboardBrowserTests(args[0],output,script)){Application.Run(window);return window.ExitCode;}
    }
}
