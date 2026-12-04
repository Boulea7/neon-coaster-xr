// Root build file for the repository-root Gradle facade (T02).
// Plugin versions are declared in android/gradle/libs.versions.toml, which the
// root settings.gradle.kts registers as the `libs` version catalog.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
}
