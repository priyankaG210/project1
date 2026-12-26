# Keepora vault-pdf ProGuard / R8 consumer rules (for when R8 minify is enabled in production)
-keep class com.tom_roush.** { *; }
-dontwarn com.tom_roush.**
-dontwarn com.gemalto.jp2.**
-dontwarn org.bouncycastle.**
-dontwarn java.awt.**
-dontwarn javax.xml.**
-dontwarn javax.imageio.**
