using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Markdig;
using Markdig.Helpers;
using Markdig.Syntax;
using Markdig.Syntax.Inlines;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // GUIDE1 (Mahesh, 18 Dec 2026): the user guide as public web pages, readable without signing in, at /api/public/guide.
    // Pages come from docs/user-guide (copied next to the app on publish). Only the pages listed in Pages are served,
    // so the platform owner guide, the README and notes stay private. A business type shows only the pages its features need.
    public static class UserGuide
    {
        public sealed record GuidePage(string File, string[] Needs);

        // In reading order. Needs: the page shows for a business type that has ANY of these features (none = every type).
        // A file that does not exist yet (a later task adds it) is left out by itself.
        public static readonly IReadOnlyList<GuidePage> Pages = new[]
        {
            new GuidePage("02-first-time-setup-for-a-new-restaurant-owner.md", Array.Empty<string>()),
            new GuidePage("03-taking-orders-and-billing-cashier-and-waiter.md", Array.Empty<string>()),
            new GuidePage("keyboard-shortcuts.md", Array.Empty<string>()),
            new GuidePage("04-kitchen-screen-and-token-screen.md", new[] { Capabilities.KitchenScreen, Capabilities.Tokens }),
            new GuidePage("05-orders-page-day-close-and-expenses.md", Array.Empty<string>()),
            new GuidePage("06-stock-and-recipes.md", new[] { Capabilities.Stock }),
            new GuidePage("07-reservations.md", new[] { Capabilities.Reservations }),
            new GuidePage("08-reports-feedback-and-accountant-exports.md", Array.Empty<string>()),
            new GuidePage("09-guests-table-qr-ordering-and-feedback-qr.md", new[] { Capabilities.QrOrdering, Capabilities.Feedback }),
            new GuidePage("13-loyalty-guests.md", new[] { Capabilities.Loyalty }),
            new GuidePage("14-grocery-billing.md", new[] { "retail" }),
            new GuidePage("15-accounts.md", new[] { "accounts" }),
            new GuidePage("19-pharmacy.md", new[] { "pharmacy" }),
            new GuidePage("23-online-ordering.md", new[] { "online-ordering" }),
            new GuidePage("16-windows-app.md", Array.Empty<string>()),
            new GuidePage("17-windows-shop-pc.md", Array.Empty<string>()),
            new GuidePage("10-shop-pc-edition-licence-updates-and-backups.md", Array.Empty<string>()),
            new GuidePage("12-common-questions-and-fixes.md", Array.Empty<string>()),
        };

        private static readonly MarkdownPipeline Pipeline = new MarkdownPipelineBuilder()
            .UsePipeTables().UseAutoIdentifiers().DisableHtml().Build();
        private static readonly ConcurrentDictionary<string, (string Title, string Html, string Text)> Cache = new();
        private static readonly Regex SlugPattern = new("^[a-z0-9-]{1,80}$", RegexOptions.CultureInvariant);

        // GUIDE2 (owner, 28 Dec 2026): real pictures of the screens, from docs/user-guide/img (made by scripts/guide-shots.ps1). The number in
        // front of a title only orders the files, so visitors don't see it, and "page 3" in a text becomes a link with the name of that page.
        private const string PicturePath = "/api/public/guide/img/";
        private static readonly Regex PicturePattern = new("^[a-z0-9-]{1,60}[.]jpg$", RegexOptions.CultureInvariant);
        private static readonly Regex PictureParagraph = new("<p><img src=\"([^\"]+)\" alt=\"([^\"]*)\" /></p>", RegexOptions.CultureInvariant);
        private static readonly Regex TitleNumber = new("^[0-9]{1,2}[.] ", RegexOptions.CultureInvariant);
        private static readonly Regex PageNumber = new("(?<=[ (])page ([0-9]{1,2})(?=[).,;: ])(?! of )", RegexOptions.CultureInvariant);

        public static string SlugOf(GuidePage page) => Path.GetFileNameWithoutExtension(page.File);

        public static string? FolderOf(string contentRoot)
        {
            foreach (var root in new[] { contentRoot, AppContext.BaseDirectory })
            {
                var folder = Path.Combine(root, "docs", "user-guide");
                if (Directory.Exists(folder)) return folder;
            }
            return null;
        }

        // The listed pages that exist, for one business type (null or unknown type = all pages).
        public static List<GuidePage> PagesFor(string? folder, string? typeKey)
        {
            var type = OutletTypes.Find(typeKey);
            return Pages.Where(p => folder != null && File.Exists(Path.Combine(folder, p.File)))
                .Where(p => type == null || p.Needs.Length == 0 || p.Needs.Any(n => type.Capabilities.Contains(n)))
                .ToList();
        }

        public static (string Title, string Html, string Text)? Read(string? folder, string slug)
        {
            if (folder == null || !SlugPattern.IsMatch(slug)) return null;
            var page = Pages.FirstOrDefault(p => SlugOf(p) == slug);
            if (page == null) return null;
            var path = Path.Combine(folder, page.File);
            if (!File.Exists(path)) return null;
            return Cache.GetOrAdd(slug, _ => Render(File.ReadAllText(path), folder));
        }

        // The file of a picture, or null when the name is not a plain picture name or there is no such file.
        public static string? PictureOf(string? folder, string name)
        {
            if (folder == null || !PicturePattern.IsMatch(name)) return null;
            var path = Path.Combine(folder, "img", name);
            return File.Exists(path) ? path : null;
        }

        private static string WithoutNumber(string title) => TitleNumber.Replace(title, "");

        // "page 3" = the page whose file name starts with 03-. A number without a public page stays as it is.
        private static string PageLink(string folder, Match match)
        {
            var page = Pages.FirstOrDefault(p => p.File.StartsWith(match.Groups[1].Value.PadLeft(2, '0') + "-", StringComparison.Ordinal));
            var path = page == null ? "" : Path.Combine(folder, page.File);
            if (!File.Exists(path)) return match.Value;
            var title = WithoutNumber((File.ReadLines(path).FirstOrDefault(l => l.StartsWith("# ", StringComparison.Ordinal)) ?? "# " + SlugOf(page!))[2..].Trim());
            return "page <a href=\"/api/public/guide/" + SlugOf(page!) + "\">" + E(title) + "</a>";
        }

        private static (string Title, string Html, string Text) Render(string markdown, string folder)
        {
            var doc = Markdown.Parse(markdown, Pipeline);
            var title = "User guide";
            var first = doc.Descendants<HeadingBlock>().FirstOrDefault(h => h.Level == 1);
            if (first?.Inline?.FirstChild is LiteralInline start) start.Content = new StringSlice(WithoutNumber(start.Content.ToString()));
            if (first?.Inline != null) title = InlineText(first.Inline);
            // Links to another guide page (foo.md or foo.md#part) open that page here; links to unlisted files are removed.
            foreach (var link in doc.Descendants<LinkInline>())
            {
                var url = link.Url ?? "";
                if (link.IsImage)
                {
                    link.Url = PicturePath + Path.GetFileName(url);
                    continue;
                }
                if (url.Contains("://", StringComparison.Ordinal) || url.StartsWith('#') || url.StartsWith("mailto:", StringComparison.Ordinal)
                    || url.StartsWith("tel:", StringComparison.Ordinal)) continue;
                var hash = url.IndexOf('#');
                var file = Path.GetFileName(hash >= 0 ? url[..hash] : url);
                var target = Pages.FirstOrDefault(p => p.File == file);
                link.Url = target == null ? "#" : "/api/public/guide/" + SlugOf(target) + (hash >= 0 ? url[hash..] : "");
            }
            var html = PageNumber.Replace(doc.ToHtml(Pipeline), m => PageLink(folder, m));
            // A picture alone on its line gets its words below it, and opens in full size with a click.
            html = PictureParagraph.Replace(html, "<figure><a href=\"$1\"><img src=\"$1\" alt=\"$2\" loading=\"lazy\"></a><figcaption>$2</figcaption></figure>");
            var text = WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]+>", " "));
            return (title, html, Regex.Replace(text, @"\s+", " ").Trim());
        }

        private static string InlineText(ContainerInline inline)
        {
            var sb = new StringBuilder();
            foreach (var child in inline.Descendants<LiteralInline>()) sb.Append(child.Content.ToString());
            return sb.ToString().Trim();
        }

        private static string E(string text) => WebUtility.HtmlEncode(text);

        private static string TypeQuery(string? typeKey) => OutletTypes.Find(typeKey) is { } t ? "?type=" + Uri.EscapeDataString(t.Key) : "";

        private const string Style = """
            body{font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;margin:0;color:#1d2420;background:#f4f6f5;line-height:1.55}
            header{background:#0f7b5a;color:#fff;padding:14px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
            header a{color:#fff;text-decoration:none;font-weight:700;font-size:1.15rem}
            header form{display:flex;gap:6px;flex-wrap:wrap}
            header select,header input,header button{font:inherit;padding:6px 8px;border-radius:6px;border:1px solid #c9d3ce}
            .wrap{display:grid;grid-template-columns:270px 1fr;gap:20px;max-width:1200px;margin:0 auto;padding:20px}
            nav{background:#fff;border-radius:10px;padding:12px 14px;align-self:start;position:sticky;top:12px}
            nav ol{padding-left:20px;margin:6px 0} nav a{color:#0b5c43} nav .here{font-weight:700}
            main{background:#fff;border-radius:10px;padding:20px 28px;min-width:0}
            main table{border-collapse:collapse;width:100%;display:block;overflow-x:auto} main th,main td{border:1px solid #d6dedb;padding:6px 8px;text-align:left;vertical-align:top}
            main th{background:#eef3f1} main a{color:#0b5c43} code{background:#eef3f1;padding:1px 4px;border-radius:4px}
            .types{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;padding:0;list-style:none}
            .types a{display:block;background:#fff;border:1px solid #d6dedb;border-radius:10px;padding:12px;color:#1d2420;text-decoration:none}
            .types b{color:#0b5c43} .hit{margin:0 0 14px} .hit small{color:#56635d}
            figure{margin:18px 0} figure img{display:block;max-width:100%;max-height:640px;border:1px solid #d6dedb;border-radius:8px} figcaption{color:#56635d;font-size:.9rem;margin-top:6px}
            footer{text-align:center;color:#56635d;font-size:.9rem;padding:20px}
            @media (max-width:800px){.wrap{grid-template-columns:1fr} nav{position:static}}
            @media print{header form,nav,footer{display:none}.wrap{display:block;padding:0} main{padding:0}}
            """;

        private static string Layout(string title, string? typeKey, string? query, string nav, string body)
        {
            var type = OutletTypes.Find(typeKey);
            var options = new StringBuilder("<option value=\"\">All business types</option>");
            foreach (var t in OutletTypes.All)
                options.Append("<option value=\"").Append(E(t.Key)).Append('"').Append(t == type ? " selected" : "").Append('>').Append(E(t.Name)).Append("</option>");
            return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
                + "<title>" + E(title) + " | AllInOne POS user guide</title><meta name=\"description\" content=\"How to use AllInOne POS: " + E(title) + "\">"
                + "<style>" + Style + "</style></head><body>"
                + "<header><a href=\"/api/public/guide" + TypeQuery(typeKey) + "\">AllInOne POS user guide</a>"
                + "<form method=\"get\" action=\"/api/public/guide\" role=\"search\"><label for=\"type\" hidden>Business type</label>"
                + "<select id=\"type\" name=\"type\">" + options + "</select>"
                + "<label for=\"q\" hidden>Search</label><input id=\"q\" name=\"q\" type=\"search\" placeholder=\"Search the guide\" value=\"" + E(query ?? "") + "\" maxlength=\"60\">"
                + "<button type=\"submit\">Show</button></form></header>"
                + "<div class=\"wrap\"><nav aria-label=\"Guide pages\">" + nav + "</nav><main>" + body + "</main></div>"
                + "<footer><a href=\"/\">Back to AllInOne POS</a> · <a href=\"/login\">Sign in</a></footer></body></html>";
        }

        private static string Nav(string? folder, string? typeKey, string? current)
        {
            var sb = new StringBuilder("<b>").Append(E(OutletTypes.Find(typeKey)?.Name ?? "All business types")).Append("</b><ol>");
            foreach (var p in PagesFor(folder, typeKey))
            {
                var slug = SlugOf(p);
                var title = Read(folder, slug)?.Title ?? slug;
                sb.Append("<li><a").Append(slug == current ? " class=\"here\" aria-current=\"page\"" : "")
                  .Append(" href=\"/api/public/guide/").Append(slug).Append(TypeQuery(typeKey)).Append("\">").Append(E(title)).Append("</a></li>");
            }
            return sb.Append("</ol>").ToString();
        }

        private static IResult Html(string html, int statusCode = StatusCodes.Status200OK) => Results.Content(html, "text/html; charset=utf-8", statusCode: statusCode);

        public static WebApplication MapUserGuideEndpoints(this WebApplication app)
        {
            var guide = app.MapGroup("/api/public/guide").AllowAnonymous().WithTags("User guide");

            guide.MapGet("", (string? type, string? q, IWebHostEnvironment env) =>
            {
                var folder = FolderOf(env.ContentRootPath);
                var pages = PagesFor(folder, type);
                var query = (q ?? "").Trim();
                if (query.Length > 60) query = query[..60];
                var body = new StringBuilder();
                if (query.Length >= 2)
                {
                    body.Append("<h1>Search: ").Append(E(query)).Append("</h1>");
                    var hits = 0;
                    foreach (var p in pages)
                    {
                        var page = Read(folder, SlugOf(p));
                        if (page is not { } found) continue;
                        var at = found.Text.IndexOf(query, StringComparison.OrdinalIgnoreCase);
                        if (at < 0 && found.Title.IndexOf(query, StringComparison.OrdinalIgnoreCase) < 0) continue;
                        hits++;
                        var start = Math.Max(0, at - 80);
                        var snippet = at < 0 ? "" : found.Text.Substring(start, Math.Min(220, found.Text.Length - start));
                        body.Append("<p class=\"hit\"><a href=\"/api/public/guide/").Append(SlugOf(p)).Append(TypeQuery(type)).Append("\">")
                            .Append(E(found.Title)).Append("</a><br><small>…").Append(E(snippet)).Append("…</small></p>");
                    }
                    if (hits == 0) body.Append("<p>Nothing found. Try another word.</p>");
                }
                else if (OutletTypes.Find(type) is { } chosen)
                {
                    body.Append("<h1>").Append(E(chosen.Name)).Append("</h1><p>").Append(E(chosen.Description))
                        .Append("</p><p>These pages explain everything a ").Append(E(chosen.Name.ToLowerInvariant()))
                        .Append(" uses in AllInOne POS. Start with the first page.</p>");
                }
                else
                {
                    body.Append("<h1>How to use AllInOne POS</h1><p>Plain-word help for owners, managers, cashiers, waiters and the kitchen. ")
                        .Append("Pick your kind of business to see only the pages you need.</p><ul class=\"types\">");
                    foreach (var t in OutletTypes.All)
                        body.Append("<li><a href=\"/api/public/guide?type=").Append(Uri.EscapeDataString(t.Key)).Append("\"><b>").Append(E(t.Name))
                            .Append("</b><br><small>").Append(E(t.Description)).Append("</small></a></li>");
                    body.Append("</ul>");
                }
                return Html(Layout(query.Length >= 2 ? "Search" : "How to use AllInOne POS", type, query, Nav(folder, type, null), body.ToString()));
            }).WithName("UserGuideHome").WithSummary("The public user guide: business types, page list and search (HTML, no sign-in)");

            guide.MapGet("/img/{name}", (string name, IWebHostEnvironment env, HttpContext http) =>
            {
                if (PictureOf(FolderOf(env.ContentRootPath), name) is not { } file) return Results.NotFound();
                http.Response.Headers.CacheControl = "public, max-age=3600";
                return Results.File(file, "image/jpeg", lastModified: File.GetLastWriteTimeUtc(file));
            }).WithName("UserGuidePicture").WithSummary("One picture of the public user guide (JPEG, no sign-in)");

            guide.MapGet("/{slug}", async (string slug, string? type, IWebHostEnvironment env, HttpContext http, AppDbContext db, CancellationToken ct) =>
            {
                if (slug == HelpAnswerRules.Slug) return await HelpAnswerRules.Public(http, db, ct);
                var folder = FolderOf(env.ContentRootPath);
                if (Read(folder, slug) is not { } page)
                {
                    return Html(
                        Layout("Page not found", type, null, Nav(folder, type, null),
                            "<h1>Page not found</h1><p>This guide page was not found. Pick a page from the list or go back to the <a href=\"/api/public/guide\">user guide</a>.</p>"),
                        StatusCodes.Status404NotFound);
                }
                return Html(Layout(page.Title, type, null, Nav(folder, type, slug), page.Html));
            }).WithName("UserGuidePage").WithSummary("One page of the public user guide (HTML, no sign-in); help-answers = the added answers of the Help box (JSON)");

            return app;
        }
    }
}
