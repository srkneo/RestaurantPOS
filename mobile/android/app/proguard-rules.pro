# SQ3c (Sonar kotlin:S7204): R8 shrinks and obfuscates the release APK.
# The web pages call the two JavaScript bridges (AioPrinter and AioApp) by method name,
# so every method marked @JavascriptInterface keeps its name and its annotation.
-keepattributes *Annotation*
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
