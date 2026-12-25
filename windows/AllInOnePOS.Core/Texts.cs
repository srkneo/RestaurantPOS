namespace AllInOnePOS.Core;

// The few words of the Windows shell itself (tray menu, address window, no connection). Every other word is in the web app.
public static class Texts
{
    public static readonly string[] Languages = ["en", "gu", "hi"];

    private static readonly Dictionary<string, string[]> All = new()
    {
        ["open"] = ["Open", "ખોલો", "खोलें"],
        ["fullScreen"] = ["Full screen (F11)", "આખી સ્ક્રીન (F11)", "पूरी स्क्रीन (F11)"],
        ["startWithWindows"] = ["Start with Windows", "Windows સાથે શરૂ કરો", "Windows के साथ शुरू करें"],
        ["reload"] = ["Reload (Ctrl+F5)", "ફરી લોડ કરો (Ctrl+F5)", "फिर से लोड करें (Ctrl+F5)"],
        ["zoomIn"] = ["Larger (Ctrl +)", "મોટું (Ctrl +)", "बड़ा (Ctrl +)"],
        ["zoomOut"] = ["Smaller (Ctrl -)", "નાનું (Ctrl -)", "छोटा (Ctrl -)"],
        ["zoomReset"] = ["Normal size (Ctrl 0)", "સામાન્ય માપ (Ctrl 0)", "सामान्य आकार (Ctrl 0)"],
        ["printer"] = ["Printer", "પ્રિન્ટર", "प्रिंटर"],
        ["language"] = ["Language", "ભાષા", "भाषा"],
        ["server"] = ["POS address", "POS નું સરનામું", "POS का पता"],
        ["about"] = ["About", "વિશે", "जानकारी"],
        ["exit"] = ["Exit", "બહાર નીકળો", "बाहर निकलें"],
        ["update"] = ["Check for updates", "અપડેટ તપાસો", "अपडेट देखें"],
        ["update.none"] = ["You have the newest version.", "તમારી પાસે સૌથી નવું વર્ઝન છે.", "आपके पास सबसे नया वर्शन है।"],
        ["update.ready"] = ["Version {0} is ready. Install it now? It takes about a minute and the POS opens again by itself.",
            "વર્ઝન {0} તૈયાર છે. હમણાં ઇન્સ્ટોલ કરવું છે? લગભગ એક મિનિટ લાગશે અને POS જાતે ફરી ખૂલશે.",
            "वर्शन {0} तैयार है। अभी इंस्टॉल करें? लगभग एक मिनट लगेगा और POS अपने आप फिर खुलेगा।"],
        ["update.shop"] = ["Version {0} is ready. Billing stops on every till for about 3 minutes, and the bills are backed up first. Install it now? Windows asks for the administrator.",
            "વર્ઝન {0} તૈયાર છે. લગભગ 3 મિનિટ માટે દરેક કાઉન્ટર પર બિલિંગ બંધ રહેશે, અને પહેલાં બિલનો બેકઅપ લેવાશે. હમણાં ઇન્સ્ટોલ કરવું છે? Windows એડમિનિસ્ટ્રેટર માટે પૂછશે.",
            "वर्शन {0} तैयार है। लगभग 3 मिनट हर काउंटर पर बिलिंग बंद रहेगी, और पहले बिलों का बैकअप लिया जाएगा। अभी इंस्टॉल करें? Windows एडमिनिस्ट्रेटर के लिए पूछेगा।"],
        ["update.failed"] = ["The update could not be downloaded. The POS goes on working; try again later.",
            "અપડેટ ડાઉનલોડ ન થયું. POS ચાલુ રહેશે; પછીથી ફરી પ્રયત્ન કરો.",
            "अपडेट डाउनलोड नहीं हुआ। POS चलता रहेगा; बाद में फिर कोशिश करें।"],
        ["server.title"] = ["Address of your POS", "તમારા POS નું સરનામું", "आपके POS का पता"],
        ["server.hint"] = ["Leave vyompos.in unless your POS runs on a PC in your shop. Then type that PC's address, for example 192.168.1.20.",
            "તમારું POS દુકાનના PC પર ન ચાલતું હોય તો vyompos.in રહેવા દો. દુકાનના PC માટે તેનું સરનામું લખો, જેમ કે 192.168.1.20.",
            "अगर आपका POS दुकान के PC पर नहीं चलता, तो vyompos.in रहने दें। दुकान के PC के लिए उसका पता लिखें, जैसे 192.168.1.20।"],
        ["server.save"] = ["Save", "સેવ કરો", "सेव करें"],
        ["server.find"] = ["Find the shop PC", "દુકાનનું PC શોધો", "दुकान का PC खोजें"],
        ["server.none"] = ["No shop PC found. Is it switched on and on the same Wi-Fi or network?",
            "દુકાનનું PC મળ્યું નહીં. તે ચાલુ છે અને એ જ Wi-Fi કે નેટવર્ક પર છે?",
            "दुकान का PC नहीं मिला। क्या वह चालू है और उसी Wi-Fi या नेटवर्क पर है?"],
        ["cancel"] = ["Cancel", "રદ કરો", "रद्द करें"],
        [ServerAddress.Empty] = ["Type the address.", "સરનામું લખો.", "पता लिखें।"],
        [ServerAddress.Wrong] = ["This is not an address. Type it like vyompos.in or 192.168.1.20.", "આ સરનામું નથી. vyompos.in અથવા 192.168.1.20 જેવું લખો.", "यह पता नहीं है। vyompos.in या 192.168.1.20 जैसा लिखें।"],
        [ServerAddress.NeedsHttps] = ["An address on the internet must start with https://.", "ઇન્ટરનેટ પરનું સરનામું https:// થી શરૂ થવું જોઈએ.", "इंटरनेट का पता https:// से शुरू होना चाहिए।"],
        [ServerAddress.NoSignIn] = ["Leave the user name and password out of the address.", "સરનામામાં યુઝર નામ કે પાસવર્ડ ન લખો.", "पते में यूज़र नाम या पासवर्ड न लिखें।"],
        ["offline.title"] = ["No connection to the POS", "POS સાથે કનેક્શન નથી", "POS से कनेक्शन नहीं है"],
        ["offline.text"] = ["Check the internet or the shop network. This page tries again by itself every few seconds.",
            "ઇન્ટરનેટ અથવા દુકાનનું નેટવર્ક તપાસો. આ પેજ થોડી સેકન્ડે જાતે ફરી પ્રયત્ન કરે છે.",
            "इंटरनेट या दुकान का नेटवर्क देखें। यह पेज कुछ सेकंड में अपने आप फिर कोशिश करता है।"],
        ["offline.shop"] = ["The POS runs on this PC. After switching on the PC it needs up to a minute. This page opens it by itself.",
            "POS આ PC પર જ ચાલે છે. PC ચાલુ કર્યા પછી એક મિનિટ સુધી લાગી શકે. આ પેજ તેને જાતે ખોલશે.",
            "POS इसी PC पर चलता है। PC चालू करने के बाद एक मिनट तक लग सकता है। यह पेज उसे अपने आप खोलेगा।"],
        ["offline.retry"] = ["Try again", "ફરી પ્રયત્ન કરો", "फिर कोशिश करें"],
        ["webFailed"] = ["The POS window could not start. Restart this PC. If it happens again, run the AllInOne POS installer again.\n\n{0}",
            "POS ની વિન્ડો શરૂ ન થઈ. આ PC રીસ્ટાર્ટ કરો. ફરી થાય તો AllInOne POS નું ઇન્સ્ટોલર ફરી ચલાવો.\n\n{0}",
            "POS की विंडो शुरू नहीं हुई। यह PC रीस्टार्ट करें। फिर हो तो AllInOne POS का इंस्टॉलर फिर चलाएँ।\n\n{0}"],
        ["noWebView"] = ["This PC has no WebView2 yet. Run the AllInOne POS installer again: it installs it.",
            "આ PC માં હજી WebView2 નથી. AllInOne POS નું ઇન્સ્ટોલર ફરી ચલાવો: તે ઇન્સ્ટોલ કરી દેશે.",
            "इस PC में अभी WebView2 नहीं है। AllInOne POS का इंस्टॉलर फिर चलाएँ: वह इसे इंस्टॉल कर देगा।"],
    };

    public static IEnumerable<string> Keys => All.Keys;

    public static string? Known(string? language) => language is not null && Languages.Contains(language) ? language : null;

    // The language chosen in the app, else the PC's own when it is Gujarati or Hindi, else English.
    public static string Language(string? chosen, string pc) => Known(chosen) ?? Known(pc.Length >= 2 ? pc[..2].ToLowerInvariant() : null) ?? "en";

    public static string Get(string key, string language, params object[] values)
    {
        if (!All.TryGetValue(key, out var texts)) return key;
        var text = texts[Math.Max(0, Array.IndexOf(Languages, language))];
        return values.Length == 0 ? text : string.Format(System.Globalization.CultureInfo.InvariantCulture, text, values);
    }
}
