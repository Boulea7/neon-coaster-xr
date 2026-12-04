import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// ---------------------------------------------------------------------------
// Release signing (T03).
//
// The Vibe Lab cloud builds the pinned commit with JDK 17 and signs the APK
// centrally, so the DEFAULT release build stays unsigned and never requires a
// keystore. The long-term owner keystore (U2, generated and kept offline by the
// user) is wired through, in priority order:
//   1. environment variables NEONCOASTER_KEYSTORE_FILE /
//      NEONCOASTER_KEYSTORE_PASSWORD / NEONCOASTER_KEY_ALIAS /
//      NEONCOASTER_KEY_PASSWORD (used by CI signing jobs);
//   2. a gitignored keystore.properties next to the android Gradle root
//      (android/keystore.properties, see keystore.properties.example) or at the
//      repository root (repository-root Gradle facade).
// Local headset regression against the existing debug-signed install chain
// can opt into the debug signing config with -Pneoncoaster.debugSigning=true
// or NEONCOASTER_DEBUG_SIGNING=1.
// ---------------------------------------------------------------------------
class ReleaseSigningMaterial(
    val storeFile: File,
    val storePassword: String,
    val keyAlias: String,
    val keyPassword: String,
)

fun resolveReleaseSigning(): ReleaseSigningMaterial? {
    val envFile = System.getenv("NEONCOASTER_KEYSTORE_FILE")
    val envStorePassword = System.getenv("NEONCOASTER_KEYSTORE_PASSWORD")
    val envKeyAlias = System.getenv("NEONCOASTER_KEY_ALIAS")
    val envKeyPassword = System.getenv("NEONCOASTER_KEY_PASSWORD")
    if (!envFile.isNullOrBlank() && !envStorePassword.isNullOrBlank() &&
        !envKeyAlias.isNullOrBlank() && !envKeyPassword.isNullOrBlank()
    ) {
        return ReleaseSigningMaterial(
            File(envFile),
            envStorePassword,
            envKeyAlias,
            envKeyPassword,
        )
    }

    val propertiesFile = sequenceOf(
        rootProject.file("keystore.properties"),
        rootProject.file("android/keystore.properties"),
    ).firstOrNull { it.isFile } ?: return null

    val props = Properties()
    propertiesFile.inputStream().use { props.load(it) }
    val storePath = props.getProperty("storeFile")?.takeIf { !it.isNullOrBlank() } ?: return null
    val storeFile = File(storePath).let { if (it.isAbsolute) it else propertiesFile.parentFile.resolve(it) }
    val storePassword = props.getProperty("storePassword") ?: return null
    val keyAlias = props.getProperty("keyAlias") ?: return null
    val keyPassword = props.getProperty("keyPassword") ?: return null
    return ReleaseSigningMaterial(storeFile, storePassword, keyAlias, keyPassword)
}

val releaseSigning = resolveReleaseSigning()
val debugSigningRequested =
    (project.findProperty("neoncoaster.debugSigning") as? String)?.toBoolean() == true ||
        System.getenv("NEONCOASTER_DEBUG_SIGNING") == "1"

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

    signingConfigs {
        if (releaseSigning != null) {
            create("release") {
                storeFile = releaseSigning.storeFile
                storePassword = releaseSigning.storePassword
                keyAlias = releaseSigning.keyAlias
                keyPassword = releaseSigning.keyPassword
            }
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
            when {
                // Long-term owner keystore (keystore.properties / env / CI secrets).
                releaseSigning != null -> signingConfig = signingConfigs.getByName("release")
                // Explicit local opt-in for debug-signed headset regression builds.
                debugSigningRequested -> signingConfig = signingConfigs.getByName("debug")
                // Default: no signing configuration -> app-release-unsigned.apk
                // for the Vibe Lab cloud unified signing path.
                else -> Unit
            }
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
