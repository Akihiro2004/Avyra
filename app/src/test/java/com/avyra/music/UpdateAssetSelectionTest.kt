package com.avyra.music

import com.avyra.music.data.AppUpdateChecker
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UpdateAssetSelectionTest {

    private val release = Json.parseToJsonElement(
        """
        {"assets":[
          {"name":"Avyra-v1.9.1.apk","browser_download_url":"https://x/universal","state":"uploaded","digest":"sha256:${"a".repeat(64)}","size":100},
          {"name":"Avyra-v1.9.1_arm64-v8a.apk","browser_download_url":"https://x/arm64","state":"uploaded","digest":"sha256:${"b".repeat(64)}","size":70},
          {"name":"Avyra-v1.9.1_armeabi-v7a.apk","browser_download_url":"https://x/arm","state":"uploaded","digest":"sha256:${"c".repeat(64)}","size":60},
          {"name":"AvyraTV-v1.9.1.apk","browser_download_url":"https://x/tv","state":"uploaded","digest":"sha256:${"d".repeat(64)}","size":90}
        ]}
        """.trimIndent(),
    ).jsonObject

    @Test
    fun `the device ABI split wins over the universal APK`() {
        val asset = AppUpdateChecker.selectUpdateApk(release, listOf("arm64-v8a", "armeabi-v7a"), "Avyra-")
        assertEquals("Avyra-v1.9.1_arm64-v8a.apk", asset?.name)
        assertEquals("https://x/arm64", asset?.url)
        assertEquals("b".repeat(64), asset?.sha256)
        assertEquals(70L, asset?.size)
    }

    @Test
    fun `the universal APK is the fallback when no ABI matches`() {
        val asset = AppUpdateChecker.selectUpdateApk(release, listOf("x86_64"), "Avyra-")
        assertEquals("Avyra-v1.9.1.apk", asset?.name)
    }

    @Test
    fun `the TV APK is never selected by the phone prefix`() {
        val asset = AppUpdateChecker.selectUpdateApk(release, listOf("arm64-v8a"), "Avyra-")
        assertEquals("Avyra-v1.9.1_arm64-v8a.apk", asset?.name)
        assertNull(AppUpdateChecker.selectUpdateApk(release, emptyList(), "NoSuchPrefix-"))
    }

    @Test
    fun `a different or unreadable package is refused, never thrown`() {
        assertEquals(true, AppUpdateChecker.isExpectedPackage("com.avyra.music", "com.avyra.music"))
        // A dev build offered the release APK.
        assertEquals(false, AppUpdateChecker.isExpectedPackage("com.avyra.music", "com.dev.avyra"))
        assertEquals(false, AppUpdateChecker.isExpectedPackage(null, "com.avyra.music"))
    }

    private fun feed(vararg releases: String) = Json.parseToJsonElement(releases.joinToString(",", "[", "]"))

    private fun rel(tag: String, vararg assets: String, extra: String = "") =
        """{"tag_name":"$tag","html_url":"https://x/$tag","body":"notes"$extra,"assets":[${assets.joinToString(",") {
            """{"name":"$it","browser_download_url":"https://x/$it","state":"uploaded","digest":"sha256:${"e".repeat(64)}","size":1}"""
        }}]}"""

    @Test
    fun `a desktop-only release is not an update for the phone or TV`() {
        val desktopOnly = feed(rel("v1.1.9", "Avyra-Setup-1.1.9.exe"))
        assertNull(AppUpdateChecker.newestUpdate(desktopOnly, listOf("arm64-v8a"), "", "1.1.8"))
        assertNull(AppUpdateChecker.newestUpdate(desktopOnly, listOf("arm64-v8a"), "AvyraTV-", "1.1.8"))
    }

    @Test
    fun `the APK added to the release later makes it an update`() {
        val later = feed(rel("v1.1.9", "Avyra-Setup-1.1.9.exe", "Avyra-v1.1.9.apk"))
        val update = AppUpdateChecker.newestUpdate(later, listOf("arm64-v8a"), "", "1.1.8")
        assertEquals("1.1.9", update?.version)
        assertEquals("https://x/Avyra-v1.1.9.apk", update?.apkUrl)
        assertEquals("notes", update?.notes)
        // The TV only follows its own APK.
        assertNull(AppUpdateChecker.newestUpdate(later, listOf("arm64-v8a"), "AvyraTV-", "1.1.8"))
    }

    @Test
    fun `a newer release for another app does not hide an older one with this app's APK`() {
        val releases = feed(rel("v1.2.0", "Avyra-Setup-1.2.0.exe"), rel("v1.1.9", "Avyra-v1.1.9.apk"), rel("v1.1.8", "Avyra-v1.1.8.apk"))
        assertEquals("1.1.9", AppUpdateChecker.newestUpdate(releases, listOf("arm64-v8a"), "", "1.1.7")?.version)
        assertNull(AppUpdateChecker.newestUpdate(releases, listOf("arm64-v8a"), "", "1.1.9"))
    }

    @Test
    fun `drafts and pre-releases are skipped, and a single release object still works`() {
        val releases = feed(
            rel("v1.3.0", "Avyra-v1.3.0.apk", extra = ""","draft":true"""),
            rel("v1.2.0", "Avyra-v1.2.0.apk", extra = ""","prerelease":true"""),
            rel("v1.1.9", "Avyra-v1.1.9.apk"),
        )
        assertEquals("1.1.9", AppUpdateChecker.newestUpdate(releases, listOf("arm64-v8a"), "", "1.1.8")?.version)
        val single = Json.parseToJsonElement(rel("v1.1.9", "Avyra-v1.1.9.apk"))
        assertEquals("1.1.9", AppUpdateChecker.newestUpdate(single, emptyList(), "", "1.1.8")?.version)
    }

    @Test
    fun `GitHub's latest endpoint is read as the recent list`() {
        assertEquals(
            "https://api.github.com/repos/a/b/releases?per_page=20",
            AppUpdateChecker.listUrl("https://api.github.com/repos/a/b/releases/latest"),
        )
        assertEquals("https://example.com/feed.json", AppUpdateChecker.listUrl("https://example.com/feed.json"))
    }
}
