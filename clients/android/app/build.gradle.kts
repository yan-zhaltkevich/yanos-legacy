import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing: a properties file outside the repo (storeFile, storePassword, keyAlias, keyPassword).
// Locally: ~/.android-keys/yanos-client.properties (or -Pyanos.signing=...). In CI: written from GitHub secrets.
val signingPath = (findProperty("yanos.signing") as String?)
    ?: "${System.getProperty("user.home")}/.android-keys/yanos-client.properties"
val signingFile = file(signingPath)

android {
    namespace = "app.yanos.client"
    compileSdk = 36

    defaultConfig {
        applicationId = "app.yanos.client"
        minSdk = 29
        targetSdk = 36
        // Every release raises versionCode (the update server refuses the same or a lower one). See AGENTS.md.
        versionCode = 7
        versionName = "0.6.0"
    }

    signingConfigs {
        create("release") {
            if (signingFile.exists()) {
                val p = Properties().apply { signingFile.reader().use { load(it) } }
                storeFile = signingFile.parentFile.resolve(p.getProperty("storeFile"))
                storePassword = p.getProperty("storePassword")
                keyAlias = p.getProperty("keyAlias")
                keyPassword = p.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (signingFile.exists()) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2025.10.01")
    implementation(bom)
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.navigation:navigation-compose:2.9.5")
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    implementation("androidx.browser:browser:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("androidx.media3:media3-exoplayer:1.8.0")
    implementation("androidx.media3:media3-session:1.8.0")
    implementation("androidx.media3:media3-ui:1.8.0")
    implementation("androidx.media3:media3-database:1.8.0")
    implementation("androidx.media3:media3-datasource:1.8.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("io.coil-kt.coil3:coil-svg:3.3.0")
    implementation("io.coil-kt.coil3:coil-compose:3.3.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.3.0")
}
