package com.avyra.music.data

import android.content.Context
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import com.avyra.music.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

/**
 * Avyra ships as a sideloaded APK rather than through a store, so nothing
 * pushes an update notice on its own — this reads the recent releases each
 * time the app comes to the front (and on every manual check) and offers the
 * newest one that is newer than the running build *and carries this build's
 * own APK*. The phone, TV and desktop apps share one release feed: a release
 * with only the desktop installer, or whose APK isn't uploaded yet, is not an
 * update here, and shows up as one the moment the APK is added to it.
 *
 * The update itself is also handled here: the release's `.apk` asset is
 * downloaded into the app's cache and handed to the system package installer,
 * so the whole round trip stays inside the app instead of bouncing out to a
 * browser.
 *
 * The feed is *configured*, never hardcoded — see [endpoint]. Avyra is a
 * separate application id signed with a separate key, so pointing this at
 * somebody else's repository would offer the listener an APK that cannot
 * update this app and installs alongside it as a second, unrelated one. Blank
 * by default, which makes the whole feature a silent no-op until
 * `AVYRA_UPDATE_API_URL` is set in `local.properties`.
 */
object AppUpdateChecker {

    private const val TAG = "Avyra"

    data class UpdateInfo(
        val version: String,
        val releaseUrl: String,
        val apkUrl: String?,
        /** SHA-256 GitHub published for the asset, without the `sha256:` prefix. */
        val apkSha256: String? = null,
        val apkSize: Long? = null,
        /** The release's own Markdown body, shown as this update's "what's new". */
        val notes: String?,
    )

    internal data class UpdateAsset(
        val name: String,
        val url: String,
        val sha256: String?,
        val size: Long?,
    )

    private const val CACHE_SUBDIR = "updates"

    private val json = Json { ignoreUnknownKeys = true }

    private val _available = MutableStateFlow<UpdateInfo?>(null)
    val available = _available.asStateFlow()

    /** Where this update's APK download currently stands, for the dialog's progress row. */
    sealed interface DownloadState {
        data object Idle : DownloadState
        data class Downloading(val fraction: Float) : DownloadState
        data class Ready(val file: File) : DownloadState
        data class Failed(val message: String) : DownloadState
    }

    private val _download = MutableStateFlow<DownloadState>(DownloadState.Idle)
    val download = _download.asStateFlow()

    /**
     * How the last *user-initiated* check went.
     *
     * [available] cannot answer this. It holds an update or null, and null is
     * three different things: not looked yet, looked and you are current, and
     * looked and the network refused. That ambiguity is fine for the silent
     * poll at launch — nothing is waiting on it — and useless for a button,
     * where saying nothing back is indistinguishable from the button being
     * broken. So the manual path reports separately and leaves [available] to
     * mean what it always meant.
     */
    sealed interface CheckState {
        data object Idle : CheckState
        data object Checking : CheckState
        data object UpToDate : CheckState
        data class Found(val version: String) : CheckState
        data class Failed(val reason: String) : CheckState

        /** No endpoint compiled in — see `AVYRA_UPDATE_API_URL`. */
        data object NotConfigured : CheckState
    }

    private val _checkState = MutableStateFlow<CheckState>(CheckState.Idle)
    val checkState = _checkState.asStateFlow()

    /** Set from the UI thread when the user cancels; polled between network reads. */
    @Volatile
    private var downloadCancelled = false

    /**
     * The download's own scope, deliberately not the caller's — see
     * [downloadApk] for why that distinction is the whole fix.
     */
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var job: Job? = null

    /** Attempts per download, and the base gap between them. */
    private const val ATTEMPTS = 4
    private const val RETRY_DELAY_MS = 1_500L

    /**
     * The silent poll at launch. Publishes an update if there is one and says
     * nothing otherwise — see [CheckState] for why that is wrong for a button
     * and right here.
     */
    suspend fun check() {
        val now = SystemClock.elapsedRealtime()
        // Coming back to the app twice in a minute is one check: GitHub allows 60 an hour per address.
        if (lastAutoCheck != 0L && now - lastAutoCheck < AUTO_CHECK_GAP_MS) return
        lastAutoCheck = now
        fetchLatest()
    }

    @Volatile
    private var lastAutoCheck = 0L
    private const val AUTO_CHECK_GAP_MS = 60_000L

    /**
     * The same lookup, reported.
     *
     * Runs on [Dispatchers.IO] like everything else here, and drives
     * [checkState] through Checking into exactly one outcome so the UI can
     * show a result either way. [available] is still set on success, so the
     * full update dialog works from a manual check exactly as it does from
     * the automatic one.
     */
    suspend fun checkNow() {
        _checkState.value = CheckState.Checking
        _checkState.value = fetchLatest()
    }

    /** Back to quiet once a result has been read — see the pill's dismissal. */
    fun clearCheckState() {
        _checkState.value = CheckState.Idle
    }

    private suspend fun fetchLatest(): CheckState = withContext(Dispatchers.IO) {
        val endpoint = BuildConfig.UPDATE_API_URL.takeIf { it.isNotBlank() }
            ?: return@withContext CheckState.NotConfigured
        runCatching {
            val request = Request.Builder()
                .url(listUrl(endpoint))
                .header("Accept", "application/vnd.github+json")
                .header("Cache-Control", "no-cache")
                .build()
            val body = Http.client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) error("HTTP ${response.code}") else response.body?.string()
            } ?: error("Empty response")
            val update = newestUpdate(
                json.parseToJsonElement(body),
                Build.SUPPORTED_ABIS.toList(),
                BuildConfig.UPDATE_APK_PREFIX,
                BuildConfig.VERSION_NAME,
            )
            if (update != null) {
                _available.value = update
                CheckState.Found(update.version)
            } else {
                // Nothing for this app (an APK taken back down included): back to up to date,
                // unless that APK is mid-download.
                if (job?.isActive != true) _available.value = null
                CheckState.UpToDate
            }
        }.getOrElse { CheckState.Failed(it.message ?: "Couldn’t reach the release feed") }
    }

    /**
     * Wipes any APK left over from a previous run. Called once at cold start
     * so a downloaded update is only ever "Install Now" for the session that
     * downloaded it — the next launch starts clean rather than trying to work
     * out whether a leftover file is still good.
     */
    suspend fun clearCache(context: Context) = withContext(Dispatchers.IO) {
        File(context.cacheDir, CACHE_SUBDIR).listFiles()?.forEach { it.delete() }
    }

    /**
     * `…/releases/latest` names one release, which may be another app's (a
     * desktop-only release) and would hide an older one that has this app's
     * APK, so the recent list is read instead. Any other endpoint is used as given.
     */
    internal fun listUrl(endpoint: String): String =
        endpoint.replace(Regex("/releases/latest/?$"), "/releases?per_page=20")

    /**
     * The newest published release that is newer than [current] and carries an
     * APK for this build ([selectUpdateApk]); null when there is none. [feed] is
     * GitHub's release list, or one release object from a custom endpoint.
     */
    internal fun newestUpdate(feed: JsonElement, abis: List<String>, prefix: String, current: String): UpdateInfo? {
        val releases = when (feed) {
            is JsonArray -> feed.mapNotNull { it as? JsonObject }
            is JsonObject -> listOf(feed)
            else -> error("Malformed release feed")
        }
        fun JsonObject.text(key: String) = this[key]?.jsonPrimitive?.contentOrNull
        fun JsonObject.flag(key: String) = this[key]?.jsonPrimitive?.booleanOrNull == true
        return releases.mapNotNull { release ->
            if (release.flag("draft") || release.flag("prerelease")) return@mapNotNull null
            val version = release.text("tag_name")?.removePrefix("v") ?: return@mapNotNull null
            if (!isNewer(version, current)) return@mapNotNull null
            val asset = selectUpdateApk(release, abis, prefix) ?: return@mapNotNull null
            UpdateInfo(
                version = version,
                releaseUrl = release.text("html_url") ?: return@mapNotNull null,
                apkUrl = asset.url,
                apkSha256 = asset.sha256,
                apkSize = asset.size,
                notes = release.text("body"),
            )
        }.reduceOrNull { best, next -> if (isNewer(next.version, best.version)) next else best }
    }

    /**
     * The release usually carries exactly one `.apk`; take its direct download
     * URL. A release without one (source-only draft, renamed asset) leaves
     * [UpdateInfo.apkUrl] null and the UI falls back to opening the releases
     * page as before.
     */
    /**
     * The APK this build should install. A release carries the phone APK and
     * the TV ones (`AvyraTV-…`) side by side: the phone build skips the TV
     * files, and the TV build takes the one for this device's ABI, falling
     * back to the universal one.
     */
    internal fun selectUpdateApk(
        release: JsonObject,
        supportedAbis: List<String>,
        prefix: String,
    ): UpdateAsset? {
        val tvPrefix = "AvyraTV-"
        val apks = release["assets"]?.jsonArray
            ?.mapNotNull { it as? JsonObject }
            ?.mapNotNull { asset ->
                val name = asset["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val url = asset["browser_download_url"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uploaded = name.endsWith(".apk", ignoreCase = true) &&
                    asset["state"]?.jsonPrimitive?.contentOrNull == "uploaded"
                if (!uploaded) return@mapNotNull null
                // Published with every asset since 2025, so the download can be
                // verified before the installer ever sees it.
                val digest = asset["digest"]?.jsonPrimitive?.contentOrNull
                    ?.removePrefix("sha256:")
                    ?.takeIf { it.length == 64 }
                val size = asset["size"]?.jsonPrimitive?.contentOrNull?.toLongOrNull()
                UpdateAsset(name, url, digest, size)
            }
            .orEmpty()
        val mine = if (prefix.isEmpty()) {
            apks.filterNot { it.name.startsWith(tvPrefix, ignoreCase = true) }
        } else {
            apks.filter { it.name.startsWith(prefix, ignoreCase = true) }
        }
        supportedAbis.forEach { abi ->
            mine.firstOrNull { it.name.substringBeforeLast('.').endsWith("_$abi", ignoreCase = true) }
                ?.let { return it }
            mine.firstOrNull { it.name.contains(abi) }?.let { return it }
        }
        return mine.firstOrNull { it.name.contains("universal", ignoreCase = true) }
            ?: mine.firstOrNull { it.name.substringBeforeLast('.').substringAfter(prefix).none { c -> c == '_' } }
            ?: mine.firstOrNull()
    }

    /**
     * Streams the current update's APK into the app cache, reporting progress
     * through [download]. A finished file survives a cancelled dialog: until
     * the state is reset, "Install Now" comes straight back without a second
     * download.
     *
     * Runs on this object's own [scope] rather than the caller's, and that is
     * the point rather than a detail. Both callers are composables — one a
     * `LaunchedEffect`, one a `rememberCoroutineScope` — so anything that left
     * that composition cancelled the download along with it, closing the socket
     * out from under a read already in flight. Eighty megabytes into a hundred,
     * that arrives as "Software caused connection abort" and reads as the
     * download having simply given up. Nothing on screen can interrupt it now;
     * [cancelDownload] is the only way to stop it.
     *
     * Single-flight, for a race the two callers made easy to hit: a manual
     * check that finds an update starts this *and* opens the dialog offering a
     * Download button, so tapping it started a second copy that deleted the
     * first one's half-written file out from under it.
     */
    fun downloadApk(context: Context) {
        if (job?.isActive == true) return
        // The activity that asked for this can be long gone before it finishes.
        val app = context.applicationContext
        downloadCancelled = false
        _download.value = DownloadState.Downloading(0f)
        job = scope.launch { runDownload(app) }
    }

    /**
     * One attempt per pass, each resuming where the last one stopped.
     *
     * The asset is around a hundred megabytes and phones drop connections. A
     * single unresumable stream that size fails often enough on mobile data to
     * look broken rather than unlucky, so a dropped one is picked up instead of
     * restarted — GitHub's asset host advertises `Accept-Ranges: bytes`.
     *
     * Each attempt re-requests the release URL rather than whatever it
     * redirected to last time: that redirect lands on a signed URL carrying an
     * expiry, and reusing it is how a retry earns itself a 403.
     *
     * The partial file is left behind on failure deliberately. It is what the
     * next attempt resumes from, and [clearCache] clears it at the next cold
     * start regardless.
     */
    private suspend fun runDownload(context: Context) {
        val info = _available.value ?: return
        val url = info.apkUrl ?: return
        val dir = File(context.cacheDir, CACHE_SUBDIR).apply { mkdirs() }
        val target = File(dir, "avyra-${info.version}.apk")
        // Anything else in here belongs to a version no longer being offered.
        dir.listFiles()?.forEach { if (it != target) it.delete() }

        var lastError: Throwable? = null
        for (attempt in 1..ATTEMPTS) {
            if (downloadCancelled) break
            val outcome = runCatching { fetchInto(target, url) }
            if (outcome.isSuccess) {
                if (downloadCancelled) {
                    _download.value = DownloadState.Idle
                    return
                }
                // A file that fails its published size or digest is deleted, not
                // retried: the next attempt would resume onto the same bad bytes.
                val failure = verificationFailure(target, info)
                if (failure != null) {
                    target.delete()
                    TrackLog.w(TAG, "update download rejected: $failure")
                    _download.value = DownloadState.Failed(failure)
                } else {
                    _download.value = DownloadState.Ready(target)
                }
                return
            }
            lastError = outcome.exceptionOrNull()
            TrackLog.w(TAG, "update download attempt $attempt failed: ${lastError?.message}")
            if (downloadCancelled || attempt == ATTEMPTS) break
            delay(RETRY_DELAY_MS * attempt)
        }

        _download.value = if (downloadCancelled) {
            DownloadState.Idle
        } else {
            DownloadState.Failed(lastError?.message ?: "Download failed")
        }
    }

    /**
     * Why [file] is not the asset the release published, or null when it is.
     *
     * Hashed from disk once the download is whole rather than while streaming,
     * because a resumed download only streams its tail. Either check is
     * skipped when the feed did not publish that value.
     */
    internal fun verificationFailure(file: File, info: UpdateInfo): String? {
        val expectedSize = info.apkSize
        if (expectedSize != null && file.length() != expectedSize) {
            return "Downloaded APK size does not match the release"
        }
        val expectedSha = info.apkSha256 ?: return null
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read == -1) break
                digest.update(buffer, 0, read)
            }
        }
        val actual = digest.digest().joinToString("") { "%02x".format(java.util.Locale.ROOT, it) }
        return if (expectedSha.equals(actual, ignoreCase = true)) null else "Downloaded APK failed its SHA-256 check"
    }

    /** Throws unless [target] is left holding the whole asset. */
    internal fun fetchInto(target: File, url: String) {
        val have = target.length()
        val request = Request.Builder().url(url)
            .apply { if (have > 0) header("Range", "bytes=$have-") }
            .build()

        Http.client.newCall(request).execute().use { response ->
            check(response.isSuccessful) { "Download failed: HTTP ${response.code}" }
            // 206 is the tail of the file and appends. Any other success is the
            // whole thing again — the server ignored the range — so the partial
            // has to be overwritten rather than added to.
            val resumed = response.code == 206 && have > 0
            val body = response.body ?: error("Empty download body")
            val length = body.contentLength()
            val total = if (resumed && length > 0) have + length else length

            var written = if (resumed) have else 0L
            FileOutputStream(target, resumed).use { output ->
                body.byteStream().use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (downloadCancelled) break
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                        written += read
                        if (total > 0) {
                            _download.value = DownloadState.Downloading(
                                (written.toFloat() / total).coerceIn(0f, 1f),
                            )
                        }
                    }
                }
            }
            // Belt and braces rather than the main defence. A body that stops
            // short of its own Content-Length is caught by OkHttp first, which
            // is the case GitHub's asset host produces; this covers the one it
            // cannot see, where the length was never announced and a stream
            // that ends early is indistinguishable from one that finished. A
            // short file here would reach the installer as a corrupt package,
            // reported as a bad APK rather than as a failed download.
            check(downloadCancelled || total <= 0 || written >= total) {
                "Download stopped at $written of $total bytes"
            }
        }
    }

    /** Stops an in-flight download; the next read loop sees this and bails. */
    fun cancelDownload() {
        downloadCancelled = true
    }

    /** Back to square one after a failure, so the dialog offers Download again. */
    fun resetDownload() {
        _download.value = DownloadState.Idle
    }

    /**
     * Installs a downloaded APK, and puts the app back on screen afterwards.
     *
     * Driven through [PackageInstaller] rather than the older
     * `ACTION_INSTALL_PACKAGE` intent, for one reason worth the extra code: a
     * session reports its outcome to a receiver, and that receiver runs *after*
     * the install, in the new build's process. An intent cannot do that. The
     * install replaces this app and kills the process that launched it, so
     * there is no result to come back to and nothing left to relaunch from —
     * which is why the intent version always ended with the app simply gone and
     * the user left on their home screen. See [UpdateInstallReceiver].
     *
     * What it cannot do is skip the confirmation. Android shows a system
     * install prompt for every install by an ordinary app, and no permission
     * available to one removes it — `REQUEST_INSTALL_PACKAGES` only earns the
     * right to ask. So the honest shape of this is: one tap here, one tap on
     * the system dialog, and the app reopens itself.
     *
     * Sideloaded apps also need the user's blessing per app ("install unknown
     * apps"). Without it the session is refused, so the user is sent to that
     * switch first and taps Update again after.
     */
    fun installApk(context: Context, file: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            runCatching {
                context.startActivity(
                    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                        .setData(Uri.parse("package:${context.packageName}"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
            return
        }
        // Digest and size were checked when the download finished; also refuse
        // an APK that is a different package (a dev build offered the release
        // one), which would otherwise end in a silent failed install. Reported
        // through the download state, never thrown: this runs from a click.
        val archive = runCatching { context.packageManager.getPackageArchiveInfo(file.absolutePath, 0) }.getOrNull()
        if (!isExpectedPackage(archive?.packageName, context.packageName)) {
            file.delete()
            _download.value = DownloadState.Failed("Downloaded APK is not ${context.packageName}")
            return
        }

        runCatching {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL,
            ).apply {
                setAppPackageName(context.packageName)
            }
            val sessionId = installer.createSession(params)
            installer.openSession(sessionId).use { session ->
                session.openWrite("avyra", 0, file.length()).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                // Mutable because the system fills in the confirmation intent
                // it wants shown — see [UpdateInstallReceiver]. Immutable here
                // means STATUS_PENDING_USER_ACTION arrives with nothing to
                // launch and the install silently never happens.
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        PendingIntent.FLAG_MUTABLE
                    } else {
                        0
                    }
                val callback = PendingIntent.getBroadcast(
                    context,
                    sessionId,
                    Intent(context, UpdateInstallReceiver::class.java)
                        .setPackage(context.packageName),
                    flags,
                )
                session.commit(callback.intentSender)
            }
        }.onFailure { error ->
            TrackLog.w(TAG, "could not start the update install: ${error.message}")
            _download.value = DownloadState.Failed(
                error.message ?: "Couldn’t start the installer",
            )
        }
    }

    /** Whether a downloaded APK's package is the one installed; an unreadable archive is not. */
    internal fun isExpectedPackage(archivePackage: String?, ownPackage: String): Boolean =
        archivePackage != null && archivePackage == ownPackage

    /**
     * Numeric, dot-separated comparison — "1.10" outranks "1.9".
     *
     * Anything after a "-" is dropped before comparing: the dev flavour names
     * itself "1.0.8-dev", and read as-is its last part is not a number, so the
     * build compared as 1.0.0 and was offered every release as an update.
     */
    internal fun isNewer(latest: String, current: String): Boolean {
        val l = latest.substringBefore('-').split(".").map { it.toIntOrNull() ?: 0 }
        val c = current.substringBefore('-').split(".").map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(l.size, c.size)) {
            val a = l.getOrElse(i) { 0 }
            val b = c.getOrElse(i) { 0 }
            if (a != b) return a > b
        }
        return false
    }
}
