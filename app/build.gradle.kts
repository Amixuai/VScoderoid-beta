plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.vscoderoid.pro"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.vscoderoid.pro"
        minSdk = 30
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0-r1"
        ndk { abiFilters += "arm64-v8a" }
    }
    buildTypes { release { isMinifyEnabled = false } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    // proot/loader/talloc must be extracted to nativeLibraryDir so they can be exec'd (Android W^X rule).
    packaging { jniLibs { useLegacyPackaging = true } }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("org.apache.commons:commons-compress:1.27.1")
    implementation("org.tukaani:xz:1.10")
}

// Fail the build loudly instead of shipping an APK that cannot start Debian.
val verifyProot by tasks.registering {
    doLast {
        listOf("libproot.so", "libproot-loader.so", "libtalloc.so").forEach {
            if (!file("src/main/jniLibs/arm64-v8a/$it").exists())
                throw GradleException("Missing $it - run: bash tools/fetch-proot.sh")
        }
    }
}
tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(verifyProot) }
