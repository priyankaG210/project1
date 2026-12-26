# Keepora vault-ocr ProGuard / R8 consumer rules (for when R8 minify is enabled in production)
-keep class com.google.mlkit.** { *; }
-dontwarn com.google.mlkit.**
-keep class com.google.android.gms.internal.mlkit_vision_text_common.** { *; }
