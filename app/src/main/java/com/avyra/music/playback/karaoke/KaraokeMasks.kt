package com.avyra.music.playback.karaoke

import android.content.Context
import android.media.MediaDataSource
import android.net.Uri
import android.util.Log
import com.avyra.music.playback.AudioCache
import com.avyra.music.playback.smart.AudioDecoder
import com.avyra.music.playback.smart.AutomixModels
import com.avyra.music.playback.smart.LocalAudioSource
import com.avyra.music.playback.smart.MelSpectrogram
import com.avyra.music.playback.smart.VocalSpectrogram
import com.avyra.music.playback.smart.VocalTracker
import com.avyra.music.playback.karaoke.TrackMasks.Result
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.zip.Deflater
import java.util.zip.DeflaterOutputStream
import java.util.zip.InflaterInputStream

/**
 * [TrackMasks] for the playing track and the next one, worked out on one background thread
 * while Karaoke is on: open-unmix's vocal mask first, so the cut starts on any phone, then
 * SCNet's stems where this phone can run them ([KaraokeDevice.clean]).
 *
 * Every clean window is kept in the cache folder, keyed by the copy it was worked out from,
 * so the next play of a song starts clean where the last one got to.
 *
 * Read from the very copy the player is reading: the cached rendition its URI resolves to,
 * or the local file. Automix may measure a lighter sibling rendition, but a mask is only any
 * use lined up sample for sample with the audio it is applied to, and another encode (let
 * alone another cut) is not that. Only bytes already on disk are read; a window the player
 * hasn't downloaded yet waits for it.
 */
class KaraokeMasks(context: Context) {
    data class Item(val id: String, val uri: Uri, val durationSeconds: Double)

    private val resolver = context.applicationContext.contentResolver
    private val savedDir = File(context.applicationContext.cacheDir, "karaoke")
    private val separator = StemSeparator(
        modelPath = { AutomixModels.path(AutomixModels.STEMS) },
        // Two threads: on a Galaxy S25 one ran a segment at 1.8x real time, two at 3x, and
        // four were no faster than two.
        threads = 2,
    )
    private val vocals = VocalTracker({ AutomixModels.path(AutomixModels.VOCALS) }, { 2 })
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    private var order: List<Pair<String, TrackMasks>> = emptyList()
    private var job: Job? = null

    /** True while the vocal model isn't on disk yet. */
    @Volatile var awaitingModel = false
        private set

    /** Masks for [current] and [next], current worked first; any other track's are let go. */
    @Synchronized
    fun follow(current: Item?, next: Item?): Pair<TrackMasks?, TrackMasks?> {
        val held = order.toMap()
        order = listOfNotNull(current, next).distinctBy { it.id }.map { item ->
            item.id to (held[item.id] ?: TrackMasks({ fast(item, it) }, { clean(item, it) }, { load(item, it) }, { KaraokeDevice.strong }))
        }
        if (job?.isActive != true) job = scope.launch {
            trimSaved()
            while (isActive) {
                val tracks = synchronized(this@KaraokeMasks) { order.map { it.second } }
                if (tracks.isEmpty()) break
                if (tracks.none { it.step() }) delay(IDLE_MS)
            }
        }
        val byId = order.toMap()
        return current?.let { byId[it.id] } to next?.let { byId[it.id] }
    }

    /** Karaoke is off: stop working and let every mask go, and the models with their memory. */
    @Synchronized
    fun stop() {
        job?.cancel()
        job = null
        order = emptyList()
        // On the same single thread, so after any segment still running.
        scope.launch {
            separator.close()
            vocals.release()
        }
    }

    /** ~22 s of open-unmix's vocal mask from window [index] on, standing in for every window it covers. */
    private fun fast(item: Item, index: Int): Result {
        val start = index * TrackMasks.STEP_SECONDS
        if (item.durationSeconds > 0 && start >= item.durationSeconds) return Result.PastEnd
        if (runCatching { AutomixModels.path(AutomixModels.VOCALS) }.isFailure) {
            awaitingModel = true
            AutomixModels.downloadKaraoke()
            return Result.NotYet
        }
        awaitingModel = false
        val audio = when (val read = read(item, index, FAST_SECONDS)) {
            is Audio -> read
            else -> return read as Result
        }
        val samples = minOf(audio.left.size, FAST_SAMPLES)
        val mask = vocals.mask(audio.left.copyOf(samples), audio.right.copyOf(samples), TrackMasks.MODEL_RATE)
            ?: return Result.Failed.also { Log.w(TAG, "No vocal mask for ${item.id} window $index") }
        val window = TrackMasks.Window(audio.start, mask)
        // The windows it covers all the way, the next window's edge included, or to the end of a whole copy.
        val trackEnd = if (!audio.complete) Double.MAX_VALUE else item.durationSeconds.takeIf { it > 0 } ?: 0.0
        val covers = (0 until FAST_WINDOWS).count { i ->
            window.endSeconds >= minOf((index + i + 1) * TrackMasks.STEP_SECONDS + TrackMasks.EDGE_SECONDS, trackEnd - 0.1)
        }
        return if (covers == 0) Result.NotYet else Result.Ready(window, covers)
    }

    /** SCNet's stems for window [index], kept on disk for the next play. */
    private fun clean(item: Item, index: Int): Result {
        if (!KaraokeDevice.clean) return Result.Failed
        val start = index * TrackMasks.STEP_SECONDS
        if (item.durationSeconds > 0 && start >= item.durationSeconds) return Result.PastEnd
        // path() has already asked for the download; meanwhile the fast pass carries the song.
        if (runCatching { AutomixModels.path(AutomixModels.STEMS) }.isFailure) return Result.NotYet
        val began = System.currentTimeMillis()
        val audio = when (val read = read(item, index, StemSeparator.SEGMENT_SECONDS)) {
            is Audio -> read
            else -> return read as Result
        }
        val readMillis = System.currentTimeMillis() - began
        val samples = minOf(audio.left.size, StemSeparator.SEGMENT_SAMPLES)
        val result = separator.separate(audio.left.copyOf(samples), audio.right.copyOf(samples))
            ?: return Result.Failed.also { Log.w(TAG, "No stems for ${item.id} window $index") }
        // The first full window sorts this phone into its profile (KaraokeDevice): decode and
        // inference, not the model's one-off loading, which would make every phone look slower.
        if (samples >= StemSeparator.SEGMENT_SAMPLES * 0.9 &&
            KaraokeDevice.record(TrackMasks.STEP_SECONDS, readMillis + result.millis) ==
            KaraokeDevice.Verdict.TooSlow
        ) {
            AutomixModels.deleteKaraoke()
            return Result.Failed
        }
        val window = TrackMasks.Window(audio.start, result.stems)
        save(item, index, window)
        return Result.Ready(window)
    }

    private class Audio(val left: FloatArray, val right: FloatArray, val start: Double, val complete: Boolean)

    /** [seconds] of the song from window [index] at the models' rate, or why not. */
    private fun read(item: Item, index: Int, seconds: Double): Any {
        val start = index * TrackMasks.STEP_SECONDS
        val copy = copyOf(item.uri) ?: return Result.NotYet
        val end = start + seconds
        val decoded = copy.open()?.use { AudioDecoder.decodeRegionStereo(it, start, end) }
            // A whole copy that won't decode here: past its end, unless it's the first window.
            ?: return if (!copy.complete) Result.NotYet else if (index > 0) Result.PastEnd else Result.Failed
        val (pcm, realStart) = decoded
        val left = MelSpectrogram.resample(pcm.left, pcm.sampleRate, TrackMasks.MODEL_RATE) ?: return Result.Failed
        val right = MelSpectrogram.resample(pcm.right, pcm.sampleRate, TrackMasks.MODEL_RATE) ?: return Result.Failed
        if (left.isEmpty()) return if (index > 0) Result.PastEnd else Result.Failed
        // Short of a whole segment with more still to download: the rest isn't on disk yet.
        val segment = ((minOf(start + StemSeparator.SEGMENT_SECONDS, item.durationSeconds.takeIf { it > 0 } ?: end) -
            realStart) * TrackMasks.MODEL_RATE).toInt()
        if (!copy.complete && left.size < segment * 0.98) return Result.NotYet
        return Audio(left, right, realStart, copy.complete)
    }

    private class Copy(val complete: Boolean, val open: () -> MediaDataSource?)

    private fun copyOf(uri: Uri): Copy? {
        if (LocalAudioSource.isLocal(uri)) return Copy(complete = true) { LocalAudioSource.open(resolver, uri) }
        val key = AudioCache.cacheKeyOf(uri)
        val rendition = AudioCache.renditionsOf(uri).firstOrNull { it.key == key } ?: return null
        return Copy(rendition.isComplete) { AudioCache.renditionDataSource(uri, rendition) }
    }

    /** Where window [index] of [item]'s copy is kept: one folder a copy, one file a window. */
    private fun savedFile(item: Item, index: Int): File {
        val copy = if (LocalAudioSource.isLocal(item.uri)) item.uri.toString() else AudioCache.cacheKeyOf(item.uri)
        val name = MessageDigest.getInstance("SHA-1")
            .digest("$copy|${AutomixModels.STEMS.fileName}".toByteArray())
            .joinToString("") { "%02x".format(it) }
        return File(File(savedDir, name), index.toString())
    }

    private fun save(item: Item, index: Int, window: TrackMasks.Window) {
        val stems = window.stems ?: return
        runCatching {
            val file = savedFile(item, index)
            file.parentFile?.mkdirs()
            val part = File(file.path + ".part")
            DataOutputStream(DeflaterOutputStream(part.outputStream(), Deflater(Deflater.BEST_SPEED)).buffered()).use {
                it.writeDouble(window.startSeconds)
                it.writeInt(stems.frames)
                it.write(stems.values)
            }
            part.renameTo(file)
        }.onFailure { Log.w(TAG, "Couldn't keep window $index of ${item.id}", it) }
    }

    private fun load(item: Item, index: Int): Result.Ready? {
        val file = savedFile(item, index)
        if (!file.isFile) return null
        return runCatching {
            DataInputStream(InflaterInputStream(file.inputStream()).buffered()).use {
                val start = it.readDouble()
                val frames = it.readInt()
                val values = ByteArray(StemSeparator.STEMS * StemSeparator.CHANNELS * StemSeparator.BINS * frames)
                it.readFully(values)
                file.parentFile?.setLastModified(System.currentTimeMillis())
                Result.Ready(TrackMasks.Window(start, StemSeparator.Stems(values, frames)), saved = true)
            }
        }.onFailure { file.delete() }.getOrNull()
    }

    /** Keeps the saved songs under [SAVED_BYTES], the least recently played let go first. */
    private fun trimSaved() {
        val songs = savedDir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        var kept = 0L
        for (song in songs) {
            kept += song.listFiles()?.sumOf { it.length() } ?: 0L
            if (kept > SAVED_BYTES) song.deleteRecursively()
        }
    }

    companion object {
        private const val TAG = "KaraokeMasks"
        private const val IDLE_MS = 250L

        /** open-unmix's fixed input width: ~22.3 s, three windows' worth, in one run. */
        private val FAST_SAMPLES = (VocalTracker.FIXED_FRAMES - 1) * VocalSpectrogram.hop
        private val FAST_SECONDS = FAST_SAMPLES / TrackMasks.MODEL_RATE
        private const val FAST_WINDOWS = 3

        /** ~5 MB a clean window before compression; a few songs' worth. */
        private const val SAVED_BYTES = 400L * 1024 * 1024
    }
}
