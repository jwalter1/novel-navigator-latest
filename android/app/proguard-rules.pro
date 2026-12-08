# ProGuard / R8 rules for Novel Navigator (Capacitor 8 + Firebase Auth + Credential Manager)

# Preserve Capacitor core, bridge, plugins, and @PluginMethod reflection entry points
-keep class com.getcapacitor.** { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }

# Preserve @capacitor-firebase/authentication plugin and handlers
-keep class io.capawesome.capacitorjs.plugins.firebase.authentication.** { *; }

# Preserve Android Credential Manager and Google Identity Services
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }

# Keep stack trace line numbers for Google Play Console crash reports
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Suppress harmless optional/compile-only warnings from third-party SDKs
-dontwarn com.facebook.**
-dontwarn com.google.android.gms.games.**
