plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// APP1b1: the release workflow passes the POS version (-PaioVersionName=2.5.14 -PaioVersionCode=20514) and, when the
// signing secrets exist, the keystore path in AIO_KEYSTORE. Local and pull request builds keep 0.1.0 and debug signing.
val aioVersionName = (project.findProperty("aioVersionName") as String?) ?: "0.1.0"
val aioVersionCode = (project.findProperty("aioVersionCode") as String?)?.toIntOrNull() ?: 1
val aioKeystore: String? = System.getenv("AIO_KEYSTORE")?.takeIf { it.isNotBlank() }

android {
    namespace = "pos.allinone.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "in.vyompos.app"
        minSdk = 26
        targetSdk = 35
        versionCode = aioVersionCode
        versionName = aioVersionName
    }

    signingConfigs {
        create("release") {
            if (aioKeystore != null) {
                storeFile = file(aioKeystore!!)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // SQ3c (Sonar kotlin:S7204): R8 shrinks and obfuscates the release APK; proguard-rules.pro keeps the
            // @JavascriptInterface bridge methods (AioPrinter, AioApp) that the web pages call by name.
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (aioKeystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
