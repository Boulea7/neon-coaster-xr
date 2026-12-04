// Repository-root Gradle entry for the Vibe Lab cloud build contract
// (PICO Vibe Lab requires the repository root to be the Gradle project root,
//  one Application module and a single release APK; see T02).
//
// The Android application module still lives in android/app and keeps its own
// Gradle root under android/ (used by local development and the existing CI
// android job). This root facade includes that same module via projectDir and
// reuses its version catalog, so both entry points build the identical APK.

pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
    versionCatalogs {
        create("libs") {
            from(files("android/gradle/libs.versions.toml"))
        }
    }
}

rootProject.name = "NeonCoasterXR"
include(":app")
project(":app").projectDir = file("android/app")
