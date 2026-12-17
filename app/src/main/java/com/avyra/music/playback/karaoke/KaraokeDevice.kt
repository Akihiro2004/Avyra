package com.avyra.music.playback.karaoke

import android.app.ActivityManager
import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.util.Log
import com.avyra.music.BuildConfig
import com.avyra.music.playback.smart.AutomixModels
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * What this phone can run for Karaoke. Open-unmix's vocal mask (the fast pass) runs on any
 * phone that isn't a low-memory one. SCNet's stems (the clean pass, [StemSeparator]) work a
 * 7.8 s segment in ~0.85 GB, so they need the memory and cores of a recent phone.
 *
 * Two steps for the clean pass. A phone short of memory or cores never gets it ([mayRun]),
 * so it never downloads a model it can't use. Any other phone is timed once, on the first
 * full window it works out ([record]), and sorted into a profile that is kept:
 *
 * - [Verdict.Strong], [STRONG_SPEED]x real time or more: SCNet covers the playhead from the
 *   start; the fast pass only fills in around it (for seeks).
 * - [Verdict.Capable]: the fast pass first, SCNet replacing it as it catches up.
 * - [Verdict.TooSlow], under [MIN_SPEED]x: minutes of heat for a few clean seconds, so the
 *   fast pass only, and its model is deleted.
 *
 * Until it is timed a phone is treated as Capable. The verdict is kept until the app is
 * updated, since a new version may run the model faster.
 */
object KaraokeDevice {
    /** Stored by ordinal: new ones go at the end. */
    enum class Verdict { Unknown, Capable, TooSlow, Strong }

    private val _verdict = MutableStateFlow(Verdict.Unknown)
    val verdict: StateFlow<Verdict> = _verdict.asStateFlow()

    /** Karaoke is out of reach here: a low-memory phone, where even the fast pass would crowd playback out. */
    private val _unsupported = MutableStateFlow(false)
    val unsupported: StateFlow<Boolean> = _unsupported.asStateFlow()

    /** Whether this phone may try the clean pass at all; settles at [install], false until then. */
    @Volatile var mayRun = false
        private set

    /** Whether the clean pass runs here: [mayRun], and not timed too slow. */
    val clean: Boolean get() = mayRun && _verdict.value != Verdict.TooSlow

    /** Fast enough for SCNet to cover the playhead from the start, the fast pass only filling in. */
    val strong: Boolean get() = clean && _verdict.value == Verdict.Strong

    private var prefs: SharedPreferences? = null

    fun install(context: Context) {
        val manager = context.getSystemService(ActivityManager::class.java)
        val memory = ActivityManager.MemoryInfo().also { manager?.getMemoryInfo(it) }
        mayRun = manager != null &&
            !manager.isLowRamDevice &&
            memory.totalMem >= MIN_MEMORY_BYTES &&
            Runtime.getRuntime().availableProcessors() >= MIN_CORES &&
            Build.SUPPORTED_64_BIT_ABIS.isNotEmpty()
        val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).also { prefs = it }
        // Timed again when the app or the model changes: either may run faster.
        val timedHere = stored.getInt(KEY_VERSION, -1) == BuildConfig.VERSION_CODE &&
            stored.getString(KEY_MODEL, null) == AutomixModels.STEMS.fileName
        _verdict.value = if (timedHere) {
            Verdict.entries.getOrNull(stored.getInt(KEY_VERDICT, 0)) ?: Verdict.Unknown
        } else {
            Verdict.Unknown
        }
        _unsupported.value = manager == null || manager.isLowRamDevice
        Log.i(TAG, "memory ${memory.totalMem / 1_000_000} MB, ${Runtime.getRuntime().availableProcessors()} cores: " +
            "may run $mayRun, verdict ${_verdict.value}")
    }

    /**
     * The first full window's timing: [audioSeconds] of song prepared in [millis]. Settles
     * the verdict the first time; returns it.
     */
    fun record(audioSeconds: Double, millis: Long): Verdict {
        if (_verdict.value != Verdict.Unknown) return _verdict.value
        val speed = audioSeconds * 1000.0 / millis.coerceAtLeast(1)
        val verdict = when {
            speed >= STRONG_SPEED -> Verdict.Strong
            speed >= MIN_SPEED -> Verdict.Capable
            else -> Verdict.TooSlow
        }
        Log.i(TAG, "separated ${"%.1f".format(audioSeconds)} s in $millis ms (${"%.2f".format(speed)}x): $verdict")
        _verdict.value = verdict
        prefs?.edit()
            ?.putInt(KEY_VERDICT, verdict.ordinal)
            ?.putInt(KEY_VERSION, BuildConfig.VERSION_CODE)
            ?.putString(KEY_MODEL, AutomixModels.STEMS.fileName)
            ?.apply()
        return verdict
    }

    private const val TAG = "KaraokeDevice"
    private const val PREFS = "karaoke_device"
    private const val KEY_VERDICT = "verdict"
    private const val KEY_VERSION = "version"
    private const val KEY_MODEL = "model"

    /** An 8 GB phone reports a little under 8e9 bytes, what the system keeps for itself taken off. */
    private const val MIN_MEMORY_BYTES = 7_000_000_000L
    private const val MIN_CORES = 8

    /**
     * How fast the clean pass has to be on its first, cool window to be worth running. Below
     * playback speed it can't clean everything on a first play, but it skips ahead, the fast
     * pass covers the gaps and what it cleaned is kept for the next play. Below half, a first
     * play would be mostly the fast pass anyway while the phone runs hot the whole song.
     */
    private const val MIN_SPEED = 0.5

    /**
     * How fast the clean pass has to be to start on it rather than the fast pass. Minutes of
     * SCNet heat a phone up: a Galaxy S25 charging at the same time slowed to ~55% of its
     * first window's speed, so a phone starting at 2.5x still stays ahead of playback.
     */
    private const val STRONG_SPEED = 2.5
}
