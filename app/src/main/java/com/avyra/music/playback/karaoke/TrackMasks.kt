package com.avyra.music.playback.karaoke

import com.avyra.music.playback.KaraokeMaskSource
import com.avyra.music.playback.smart.VocalTracker
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * One track's stems, worked out on [KaraokeMasks]' inference thread. Two passes:
 *
 * - **Fast**: open-unmix's vocal mask ([VocalTracker.mask]), ~22 s of song in one quick
 *   run. It only knows vocal from not-vocal, and it lets more of the voice through, but any
 *   phone keeps up with it. It covers the playhead's window and the next one first, then the
 *   rest of the song within [FAST_RANGE] windows either side, and is kept, so a seek lands
 *   on something already cut.
 * - **Clean**: SCNet's four stems ([StemSeparator]), a ~7.8 s segment at a time, worked from
 *   where the playhead will be by the time a segment is done, so a phone too slow to keep up
 *   still cleans what it can reach. Clean windows behind the playhead are let go; [KaraokeMasks]
 *   keeps them on disk, and [saved] reads one back in a moment.
 *
 * Window `k` covers [STEP_SECONDS]` * k` for ~7.8 s (the model's fixed segment), so each
 * overlaps the next by ~0.5 s. The edges of a segment are the least trustworthy part of its
 * stems, so a frame reads the earlier window until [EDGE_SECONDS] into the overlap and the
 * later one after. A fast window is longer and stands in for several indices at once.
 *
 * [step] does one unit of work (or none) and is driven by [KaraokeMasks] on its single
 * inference thread; [sharesAt] is called from the audio thread.
 */
class TrackMasks(
    private val fast: (index: Int) -> Result,
    private val clean: (index: Int) -> Result,
    /** A clean window kept from an earlier play, or null. */
    private val saved: (index: Int) -> Result.Ready? = { null },
    /**
     * A phone strong enough for SCNet to keep well ahead ([KaraokeDevice.strong]): the
     * playhead gets clean windows from the start, and the fast pass only covers the rest
     * of the song (for seeks) and a window SCNet couldn't have in time.
     */
    private val cleanFirst: () -> Boolean = { false },
) : KaraokeMaskSource {

    /** SCNet's [stems], or the fast pass's [vocal] mask; frame 0 at [startSeconds] of the track. */
    class Window private constructor(
        val startSeconds: Double,
        val stems: StemSeparator.Stems?,
        val vocal: VocalTracker.VocalMask?,
    ) {
        constructor(startSeconds: Double, stems: StemSeparator.Stems) : this(startSeconds, stems, null)
        constructor(startSeconds: Double, vocal: VocalTracker.VocalMask) : this(startSeconds, null, vocal)

        val clean: Boolean get() = stems != null
        val frames: Int get() = stems?.frames ?: vocal!!.frames
        val endSeconds: Double get() = startSeconds + frames / MODEL_FPS
    }

    sealed interface Result {
        /** [window] stands for indices `index until index + count`; [saved] when it was read back, not worked out. */
        class Ready(val window: Window, val count: Int = 1, val saved: Boolean = false) : Result
        /** The audio for it (or the model) isn't on disk yet. */
        data object NotYet : Result
        data object PastEnd : Result
        data object Failed : Result
    }

    private val fastWindows = ConcurrentHashMap<Int, Window>()
    private val cleanWindows = ConcurrentHashMap<Int, Window>()
    @Volatile private var wantedSeconds = 0.0
    @Volatile private var lastIndex = Int.MAX_VALUE
    /** How long the last clean window took to work out, decode included. */
    @Volatile private var cleanSeconds = 0.0
    /** The clean pass can't run here (a phone too slow or short of memory, or the model failed). */
    @Volatile private var cleanOff = false
    @Volatile private var fastOff = false

    /** Neither pass can run on this track. */
    val failed: Boolean get() = fastOff && cleanOff

    /** Where the player is, from the service, so windows are worked out ahead of it before the sink asks. */
    fun playheadAt(seconds: Double) {
        wantedSeconds = seconds
    }

    /** Whether the place the sink is at has its mask. */
    val ready: Boolean get() = windowFor(wantedSeconds) != null

    /** One unit of work done, or false when there was nothing to do (or nothing yet possible). */
    fun step(): Boolean {
        if (failed) return false
        val playing = indexAt(wantedSeconds)
        cleanWindows.keys.filter { it < playing }.forEach(cleanWindows::remove)
        fastWindows.keys.filter { it < playing - FAST_RANGE || it > playing + FAST_RANGE }.forEach(fastWindows::remove)
        fun live(index: Int) = index in 0..lastIndex
        val strong = cleanFirst() && !cleanOff
        // Where SCNet works from: the window the playhead will be in once one more is done.
        val cleanFrom = indexAt(wantedSeconds + cleanSeconds)
        // 1. Clean windows kept from an earlier play, just ahead: read back in a moment.
        for (index in playing..playing + 2) {
            if (live(index) && !cleanWindows.containsKey(index)) saved(index)?.let { return apply(index, it, isClean = true) }
        }
        // 2. Something under the playhead and the next window at once: SCNet where a strong
        //    phone can have it in time, the fast pass otherwise.
        for (index in playing..playing + 1) {
            if (!live(index) || cleanWindows.containsKey(index) || fastWindows.containsKey(index)) continue
            // SCNet not ready to run (its model fetching, say): the fast pass after all.
            if (strong && index >= cleanFrom && cleanAt(index)) return true
            if (!fastOff) return apply(index, fast(index), isClean = false)
        }
        // 3. A strong phone keeps SCNet just ahead before anything else.
        if (strong && cleanNear(cleanFrom) == true) return true
        // 4. The fast pass over the rest of the song around the playhead, so a seek finds it cut.
        if (!fastOff) {
            val index = ((playing + 2)..(playing + FAST_RANGE)).firstOrNull { live(it) && !fastWindows.containsKey(it) && !cleanWindows.containsKey(it) }
                ?: ((playing - FAST_RANGE).coerceAtLeast(0) until playing).firstOrNull { !fastWindows.containsKey(it) }
            if (index != null) {
                val result = fast(index)
                // Not on disk yet (still streaming): on to clean work rather than waiting for it.
                if (result != Result.NotYet) return apply(index, result, isClean = false)
            }
        }
        // 5. Clean, just ahead (a strong phone already tried, in 3).
        if (cleanOff || strong) return false
        return cleanNear(cleanFrom) ?: false
    }

    /** SCNet for the first of the three windows from [from] that isn't clean yet, or null when all are. */
    private fun cleanNear(from: Int): Boolean? =
        (from..from + 2).firstOrNull { it in 0..lastIndex && !cleanWindows.containsKey(it) }?.let(::cleanAt)

    private fun cleanAt(index: Int): Boolean {
        val began = System.nanoTime()
        val result = clean(index)
        if (result is Result.Ready && !result.saved) cleanSeconds = (System.nanoTime() - began) / 1e9
        return apply(index, result, isClean = true)
    }

    private fun apply(index: Int, result: Result, isClean: Boolean): Boolean = when (result) {
        is Result.Ready -> {
            val into = if (result.window.clean) cleanWindows else fastWindows
            for (i in index until index + result.count) into[i] = result.window
            true
        }
        Result.NotYet -> false
        Result.PastEnd -> { lastIndex = minOf(lastIndex, index - 1); false }
        Result.Failed -> { if (isClean) cleanOff = true else fastOff = true; false }
    }

    override fun sharesAt(trackSample: Long, sampleRate: Int, channel: Int, into: FloatArray): Boolean {
        val seconds = trackSample.toDouble() / sampleRate
        wantedSeconds = seconds
        val window = windowFor(seconds) ?: return false
        val frame = ((seconds - window.startSeconds) * MODEL_FPS).roundToInt()
        if (frame !in 0 until window.frames) return false
        // The cut's bins are at the stream's rate, the model's at 44.1 kHz: each takes the
        // model bin nearest its frequency.
        val scale = sampleRate / MODEL_RATE
        val bins = StemSeparator.BINS
        val stems = window.stems
        val vocal = window.vocal
        for (bin in 0 until bins) {
            val source = (bin * scale + 0.5).toInt().coerceAtMost(bins - 1)
            if (stems != null) {
                for (stem in 0 until StemSeparator.STEMS) {
                    into[stem * bins + bin] = stems.share(stem, channel, source, frame) / 255f
                }
            } else {
                // The fast pass knows only vocal and the rest: the rest is split evenly, so
                // drums, bass and instruments move it by their average.
                val voice = vocal!!.at(channel, source, frame)
                val rest = (1f - voice) / 3f
                into[StemSeparator.DRUMS * bins + bin] = rest
                into[StemSeparator.BASS * bins + bin] = rest
                into[StemSeparator.OTHER * bins + bin] = rest
                into[StemSeparator.VOCALS * bins + bin] = voice
            }
        }
        return true
    }

    /** The window a frame at [seconds] reads, by index. */
    private fun indexAt(seconds: Double): Int = floor(seconds / STEP_SECONDS).toInt().let { k ->
        if (k > 0 && seconds - k * STEP_SECONDS < EDGE_SECONDS) k - 1 else k
    }

    /** A clean window where there is one, else the fast pass's. */
    private fun windowFor(seconds: Double): Window? = pick(cleanWindows, seconds) ?: pick(fastWindows, seconds)

    private fun pick(windows: Map<Int, Window>, seconds: Double): Window? {
        val k = floor(seconds / STEP_SECONDS).toInt()
        val own = windows[k]?.takeIf { seconds >= it.startSeconds && seconds < it.endSeconds }
        val earlier = windows[k - 1]?.takeIf { seconds >= it.startSeconds && seconds < it.endSeconds - EDGE_SECONDS }
        return if (own != null && (seconds - own.startSeconds >= EDGE_SECONDS || earlier == null)) own else earlier ?: own
    }

    companion object {
        const val STEP_SECONDS = 7.3
        const val EDGE_SECONDS = 0.25
        const val MODEL_RATE = StemSeparator.RATE
        const val MODEL_FPS = MODEL_RATE / StemSeparator.HOP

        /**
         * How far either side of the playhead the fast pass reaches, in windows: ~3 min, a
         * whole song most of the time. Its windows are ~4 MB a 22 s; a long mix holds no more
         * than this much of them.
         */
        const val FAST_RANGE = 25
    }
}
