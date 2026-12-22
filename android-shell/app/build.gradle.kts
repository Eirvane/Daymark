plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/**
 * 纯 WebView 套壳：不依赖 Compose / AppCompat，
 * 页面与交互全部来自 web-app 的 dist（assets/www）。
 */
android {
    namespace = "com.qingxiao.planner.shell"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.qingxiao.planner"
        minSdk = 26
        targetSdk = 36
        versionCode = 8
        versionName = "2.2.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    // assets/www 里是构建产物（约 5.8 MB），不需要再压缩一遍
    androidResources {
        noCompress += listOf("woff2")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.webkit:webkit:1.12.1")
}
