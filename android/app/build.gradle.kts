plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

val syncWebGameDist = tasks.register<Sync>("syncWebGameDist") {
    val gameDistDir = rootProject.file("../game/dist")
    val targetAssetsDir = file("src/main/assets/web")
    onlyIf { gameDistDir.exists() && File(gameDistDir, "index.html").exists() }
    from(gameDistDir)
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
