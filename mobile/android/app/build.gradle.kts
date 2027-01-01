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

    // OFFA2b (owner, 28 Dec 2026): two apps from one project. "online" is the app that opens a POS address, as before; "offline" is
    // AllInOne POS Offline: the pages are inside the app and the phone itself is the POS (ClientApp/ClientApp/src/phone).
    flavorDimensions += "edition"
    productFlavors {
        create("online") {
            dimension = "edition"
        }
        create("offline") {
            dimension = "edition"
            applicationId = "in.vyompos.offline"
        }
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

android {
    testOptions.unitTests.isIncludeAndroidResources = true
}

// The built pages (npm run build in ClientApp/ClientApp) go into the offline app under assets/web, without the source maps.
val pagesInside = layout.buildDirectory.dir("generated/offlinePages")
val packPages by tasks.registering(Sync::class) {
    from(rootProject.file("../../ClientApp/ClientApp/dist")) {
        exclude("**/*.map", "sw.js", "landing/**")
        into("web")
    }
    into(pagesInside)
}
android.sourceSets.getByName("offline").assets.srcDir(pagesInside)
tasks.configureEach {
    if (name.startsWith("mergeOffline") && name.endsWith("Assets")) {
        dependsOn(packPages)
        doFirst {
            if (!pagesInside.get().file("web/index.html").asFile.exists()) {
                throw GradleException("Build the pages first: npm run build in ClientApp/ClientApp")
            }
        }
    } else if (name.contains("Offline") && name != "packPages") {
        mustRunAfter(packPages)
    }
}

dependencies {
    // OFFA9b: payment with Google Play, only in the offline app. Google stops an old version after two years: take a new one once a year.
    "offlineImplementation"("com.android.billingclient:billing:9.2.1")
    testImplementation("junit:junit:4.13.2")
    // The real SQLite and WebView classes of Android in a unit test (ShopDbTest).
    testImplementation("org.robolectric:robolectric:4.14.1")
}
