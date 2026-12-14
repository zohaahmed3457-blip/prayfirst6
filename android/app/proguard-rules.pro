# Preserve JavascriptInterface annotations and PrayFirstNative bridge signatures for WebView calls
-keepattributes JavascriptInterface
-keepclassmembers class com.prayfirst.android.PrayFirstNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.prayfirst.android.PrayFirstNativeBridge {
    <init>(android.content.Context);
}

# AndroidX Credential Manager + Google ID rules for release R8 builds
-keep class androidx.credentials.** { *; }
-keep interface androidx.credentials.** { *; }
-keep class androidx.credentials.playservices.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod

