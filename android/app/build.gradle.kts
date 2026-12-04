plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// The built WebXR bundle is produced by `npm run build` in game/ (CI builds it
// and downloads the game-dist artifact; local development builds it once).
// Two Gradle entry points exist: the android/ Gradle root (rootProject is
// android/, so game/dist is ../game/dist) and the repository-root facade added
// for the Vibe Lab cloud build (rootProject is the repository root, so the
// bundle is game/dist). The committed android/app/src/main/assets/web tree is
// the cloud fallback when no game/dist exists (the cloud does not run Node).
val gameDistDir: File = sequenceOf(
    rootProject.file("game/dist"),
    rootProject.file("../game/dist"),
).firstOrNull { it.isDirectory && File(it, "index.html").exists() }
    ?: rootProject.file("game/dist")

val syncWebGameDist = tasks.register<Sync>("syncWebGameDist") {
    val distDir = gameDistDir
    val targetAssetsDir = file("src/main/assets/web")
    onlyIf { File(distDir, "index.html").exists() }
    from(distDir)
    into(targetAssetsDir)
}

android {
    namespace = "dev.neoncoaster.xr"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.neoncoaster.xr"
        minSdk = 32
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        ndk {
            abiFilters.add("arm64-v8a")
        }
        androidResources {
            noCompress += listOf(".js", ".mjs", ".css", ".html", ".wasm", ".glb", ".ktx")
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    packaging {
        jniLibs {
            // Preserve 16 KB ELF page alignment required by Android 15+ and PICO OS 6.
            useLegacyPackaging = false
        }
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    kotlinOptions {
        jvmTarget = "11"
    }

    buildFeatures {
        buildConfig = true
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        checkReleaseBuilds = false
    }
}

tasks.named("preBuild") {
    dependsOn(syncWebGameDist)
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    testImplementation(libs.junit)
}
