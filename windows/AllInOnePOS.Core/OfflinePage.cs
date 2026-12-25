using System.Net;

namespace AllInOnePOS.Core;

// Shown while the POS server can't be reached (router off, shop PC still starting). Our own page, not the browser's error.
public static class OfflinePage
{
    public const string RetryMessage = "retry";

    public static string Html(string language, string origin, bool shop = false)
    {
        string T(string key) => WebUtility.HtmlEncode(Texts.Get(key, language));
        return $$"""
            <!doctype html><html lang="{{language}}"><head><meta charset="utf-8"><title>{{T("offline.title")}}</title><style>
            body{font-family:'Segoe UI','Nirmala UI',sans-serif;background:#f4f7f5;color:#1c2622;display:grid;place-items:center;min-height:100vh;margin:0}
            main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.6rem;margin:0 0 .75rem}p{font-size:1.05rem;line-height:1.5;margin:0 0 1rem}
            button{font:inherit;font-weight:600;padding:.8rem 1.6rem;border:0;border-radius:10px;background:#0d6e50;color:#fff;cursor:pointer}small{color:#5a6b63}
            </style></head><body><main><h1>{{T("offline.title")}}</h1><p>{{T(shop ? "offline.shop" : "offline.text")}}</p>
            <button autofocus onclick="chrome.webview.postMessage('{{RetryMessage}}')">{{T("offline.retry")}}</button><p></p><small>{{WebUtility.HtmlEncode(origin)}}</small></main></body></html>
            """;
    }
}
