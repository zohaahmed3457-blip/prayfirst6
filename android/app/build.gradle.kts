import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply {
    val localFile = rootProject.file("local.properties")
    if (localFile.exists()) {
        localFile.inputStream().use { load(it) }
    }
}

fun resolveBuildSetting(key: String, trimValue: Boolean = true): String? {
    val rawProp = providers.gradleProperty(key).orNull
    val prop = if (trimValue) rawProp?.trim() else rawProp
    if (!prop.isNullOrEmpty()) return prop
    val rawLocal = localProps.getProperty(key)
    val localVal = if (trimValue) rawLocal?.trim() else rawLocal
    if (!localVal.isNullOrEmpty()) return localVal
    val rawEnv = providers.environmentVariable(key).orNull ?: System.getenv(key)
    val envVal = if (trimValue) rawEnv?.trim() else rawEnv
    if (!envVal.isNullOrEmpty()) return envVal
    return null
}

fun escapeBuildConfigString(value: String): String {
    return value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
}

val firebaseAppletConfigMap: Map<*, *> = runCatching {
    val configFile = rootProject.file("../firebase-applet-config.json")
    if (configFile.exists()) {
        (JsonSlurper().parse(configFile) as? Map<*, *>) ?: emptyMap<String, Any>()
    } else {
        emptyMap<String, Any>()
    }
}.getOrElse { emptyMap<String, Any>() }

val firebaseWebClientId: String =
    resolveBuildSetting("PRAYFIRST_FIREBASE_WEB_CLIENT_ID")
        ?: (firebaseAppletConfigMap["oAuthClientId"] as? String)?.trim().orEmpty()

val androidOAuthClientId: String =
    resolveBuildSetting("PRAYFIRST_ANDROID_OAUTH_CLIENT_ID").orEmpty()

val prodWebUrl: String =
    resolveBuildSetting("PRAYFIRST_PROD_WEB_URL")
        ?: "https://appassets.androidplatform.net/index.html"
val debugWebUrl: String =
    resolveBuildSetting("PRAYFIRST_DEBUG_WEB_URL")
        ?: "https://appassets.androidplatform.net/index.html"

fun isLocalOrCleartextUrl(url: String): Boolean {
    val normalized = url.trim().lowercase()
    return !normalized.startsWith("https://") ||
        normalized.contains("localhost") ||
        normalized.contains("127.0.0.1") ||
        normalized.contains("10.0.2.2") ||
        normalized.contains("0.0.0.0")
}

val debugKeystorePath = resolveBuildSetting("PRAYFIRST_DEBUG_KEYSTORE_PATH")
val debugKeystorePassword = resolveBuildSetting("PRAYFIRST_DEBUG_KEYSTORE_PASSWORD", trimValue = false)
val debugKeyAliasValue = resolveBuildSetting("PRAYFIRST_DEBUG_KEY_ALIAS")
val debugKeyPasswordValue = resolveBuildSetting("PRAYFIRST_DEBUG_KEY_PASSWORD", trimValue = false)
val requirePersistentDebugSigning =
    resolveBuildSetting("PRAYFIRST_REQUIRE_DEBUG_SIGNING").equals("true", ignoreCase = true)

val anyDebugSigningProvided = listOf(
    debugKeystorePath,
    debugKeystorePassword,
    debugKeyAliasValue,
    debugKeyPasswordValue
).any { !it.isNullOrEmpty() }

val debugKeystoreFile = debugKeystorePath?.let { file(it) }?.takeIf { it.exists() && it.isFile }
val hasDebugSigning =
    debugKeystoreFile != null &&
        !debugKeystorePassword.isNullOrEmpty() &&
        !debugKeyAliasValue.isNullOrEmpty() &&
        !debugKeyPasswordValue.isNullOrEmpty()

val keystorePath = resolveBuildSetting("PRAYFIRST_KEYSTORE_PATH")
val keystorePassword = resolveBuildSetting("PRAYFIRST_KEYSTORE_PASSWORD")
val keyAliasValue = resolveBuildSetting("PRAYFIRST_KEY_ALIAS")
val keyPasswordValue = resolveBuildSetting("PRAYFIRST_KEY_PASSWORD")

val releaseKeystoreFile = keystorePath?.let { file(it) }?.takeIf { it.exists() && it.isFile }
val hasReleaseSigning =
    releaseKeystoreFile != null &&
        !keystorePassword.isNullOrEmpty() &&
        !keyAliasValue.isNullOrEmpty() &&
        !keyPasswordValue.isNullOrEmpty()

android {
    namespace = "com.prayfirst.android"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.prayfirst.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField(
            "String",
            "FIREBASE_WEB_CLIENT_ID",
            "\"${escapeBuildConfigString(firebaseWebClientId)}\""
        )
        buildConfigField(
            "String",
            "ANDROID_OAUTH_CLIENT_ID",
            "\"${escapeBuildConfigString(androidOAuthClientId)}\""
        )
    }

    signingConfigs {
        if (hasDebugSigning) {
            create("persistentDebug") {
                storeFile = debugKeystoreFile
                storePassword = debugKeystorePassword
                keyAlias = debugKeyAliasValue
                keyPassword = debugKeyPasswordValue
            }
        }
        if (hasReleaseSigning) {
            create("release") {
                storeFile = releaseKeystoreFile
                storePassword = keystorePassword
                keyAlias = keyAliasValue
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "PRAYFIRST_WEB_URL", "\"$debugWebUrl\"")
            buildConfigField("boolean", "ALLOW_LOCALHOST_WEBVIEW", "true")
            if (hasDebugSigning) {
                signingConfig = signingConfigs.getByName("persistentDebug")
            }
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            buildConfigField("String", "PRAYFIRST_WEB_URL", "\"$prodWebUrl\"")
            buildConfigField("boolean", "ALLOW_LOCALHOST_WEBVIEW", "false")
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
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

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

gradle.taskGraph.whenReady {
    val runningDebugTask = allTasks.any {
        it.name.contains("Debug", ignoreCase = true)
    }
    if (runningDebugTask && (requirePersistentDebugSigning || anyDebugSigningProvided) && !hasDebugSigning) {
        val reasons = buildList {
            if (debugKeystorePath.isNullOrEmpty()) {
                add("PRAYFIRST_DEBUG_KEYSTORE_PATH is missing")
            } else if (debugKeystoreFile == null) {
                add("keystore file not found at '$debugKeystorePath'")
            }
            if (debugKeystorePassword.isNullOrEmpty()) add("PRAYFIRST_DEBUG_KEYSTORE_PASSWORD is missing")
            if (debugKeyAliasValue.isNullOrEmpty()) add("PRAYFIRST_DEBUG_KEY_ALIAS is missing")
            if (debugKeyPasswordValue.isNullOrEmpty()) add("PRAYFIRST_DEBUG_KEY_PASSWORD is missing")
        }.joinToString("; ")
        throw GradleException(
            "Persistent debug signing is required/configured but invalid ($reasons). " +
                "Refusing to fall back to the default Android debug keystore."
        )
    }
    if (runningDebugTask && hasDebugSigning) {
        logger.lifecycle("PrayFirst debug signing: using persistentDebug keystore (${debugKeystoreFile?.name})")
    }
    val runningReleaseTask = allTasks.any {
        it.name.contains("Release", ignoreCase = true)
    }
    if (runningReleaseTask && isLocalOrCleartextUrl(prodWebUrl)) {
        throw GradleException(
            "Invalid PRAYFIRST_PROD_WEB_URL ('$prodWebUrl') for release build. " +
                "Release builds must use an HTTPS production URL and must never point to localhost."
        )
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
