package com.avyra.music

import android.net.Uri
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.avyra.music.playback.karaoke.KaraokeDevice
import com.avyra.music.playback.karaoke.KaraokeMasks
import com.avyra.music.playback.karaoke.StemSeparator
import com.avyra.music.playback.karaoke.TrackMasks
import com.avyra.music.playback.smart.AutomixModels
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin

/**
 * Karaoke on a song from start to finish on this device: the fast pass first, then (where
 * [KaraokeDevice.clean]) SCNet's windows, kept on disk and read back on a second play.
 * Downloads SCNet's model once if this phone runs it. Logs under `KaraokeMasksTest`.
 *
 *     adb shell am instrument -w -e class com.avyra.music.KaraokeMasksTest \
 *         com.avyra.music.dev.test/androidx.test.runner.AndroidJUnitRunner
 *
 * `-e forceClean true` runs the clean pass on a device short of its cores or memory (an
 * emulator), to test the pipeline rather than the phone.
 */
@RunWith(AndroidJUnit4::class)
class KaraokeMasksTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun fastFirstThenCleanThenSavedForTheNextPlay() {
        AutomixModels.install(context)
        KaraokeDevice.install(context)
        if (InstrumentationRegistry.getArguments().getString("forceClean") == "true") {
            KaraokeDevice::class.java.getDeclaredField("mayRun").apply { isAccessible = true }.setBoolean(null, true)
        }
        log("clean pass here: ${KaraokeDevice.clean}")
        File(context.cacheDir, "karaoke").deleteRecursively()
        val song = File(context.cacheDir, "karaoke-test.wav").also { writeSong(it, SECONDS) }
        val item = KaraokeMasks.Item("karaoke-test", Uri.fromFile(song), SECONDS.toDouble())

        // First play: the fast pass has the playhead covered within seconds.
        var masks = KaraokeMasks(context)
        var track = masks.follow(item, null).first!!
        val began = System.currentTimeMillis()
        waitFor(120_000) { track.ready }
        log("first play: cutting after ${System.currentTimeMillis() - began} ms, fast pass: ${fast(track)}")
        assertTrue("the fast pass covers the start", track.ready)

        if (!KaraokeDevice.clean) {
            masks.stop()
            return
        }
        // Then clean, kept on disk.
        val saved = File(context.cacheDir, "karaoke")
        waitFor(600_000) { (saved.walk().count { it.isFile && !it.name.endsWith(".part") }) >= 3 }
        val kept = saved.walk().filter { it.isFile }.toList()
        log("clean windows kept: ${kept.size}, ${kept.sumOf { it.length() } / 1024} KB, verdict ${KaraokeDevice.verdict.value}")
        assertTrue("clean windows kept", kept.size >= 3)
        assertTrue("clean replaced fast at the playhead", !fast(track))
        masks.stop()

        // Second play: clean from the first moment, read back rather than worked out.
        masks = KaraokeMasks(context)
        track = masks.follow(item, null).first!!
        val again = System.currentTimeMillis()
        waitFor(30_000) { track.ready }
        log("second play: cutting after ${System.currentTimeMillis() - again} ms, fast pass: ${fast(track)}")
        assertTrue("second play starts clean", track.ready && !fast(track))
        masks.stop()
    }

    @Test
    fun strongProfileStartsOnScnet() {
        AutomixModels.install(context)
        KaraokeDevice.install(context)
        if (InstrumentationRegistry.getArguments().getString("forceClean") == "true") {
            KaraokeDevice::class.java.getDeclaredField("mayRun").apply { isAccessible = true }.setBoolean(null, true)
        }
        if (!KaraokeDevice.clean) return
        // The profile a phone at 2.5x or more is kept as.
        @Suppress("UNCHECKED_CAST")
        val verdict = KaraokeDevice::class.java.getDeclaredField("_verdict").apply { isAccessible = true }
            .get(null) as kotlinx.coroutines.flow.MutableStateFlow<KaraokeDevice.Verdict>
        verdict.value = KaraokeDevice.Verdict.Strong
        File(context.cacheDir, "karaoke").deleteRecursively()
        val song = File(context.cacheDir, "karaoke-test.wav").also { writeSong(it, SECONDS) }
        val item = KaraokeMasks.Item("karaoke-strong", Uri.fromFile(song), SECONDS.toDouble())

        val masks = KaraokeMasks(context)
        val track = masks.follow(item, null).first!!
        val began = System.currentTimeMillis()
        waitFor(300_000) { track.ready }
        log("strong: cutting after ${System.currentTimeMillis() - began} ms, fast pass: ${fast(track)}")
        assertTrue("a strong phone starts on SCNet", track.ready && !fast(track))
        masks.stop()
        verdict.value = KaraokeDevice.Verdict.Unknown
    }

    /** Whether the playhead reads a fast window: one whose drums, bass and instruments all match. */
    private fun fast(track: TrackMasks): Boolean {
        val bins = StemSeparator.BINS
        val into = FloatArray(StemSeparator.STEMS * bins)
        if (!track.sharesAt(44_100L, 44_100, 0, into)) return false
        return (0 until bins).all { b ->
            into[StemSeparator.DRUMS * bins + b] == into[StemSeparator.BASS * bins + b] &&
                into[StemSeparator.BASS * bins + b] == into[StemSeparator.OTHER * bins + b]
        }
    }

    private fun waitFor(millis: Long, done: () -> Boolean) {
        val until = System.currentTimeMillis() + millis
        while (!done() && System.currentTimeMillis() < until) Thread.sleep(100)
    }

    /** A stereo WAV: a "voice" sweeping in the centre, a bass note left, a click track right. */
    private fun writeSong(file: File, seconds: Int) {
        val rate = 44_100
        val frames = rate * seconds
        val data = ByteBuffer.allocate(frames * 4).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until frames) {
            val t = i.toDouble() / rate
            val voice = 0.3 * sin(2 * PI * (300 + 100 * sin(2 * PI * 0.5 * t)) * t)
            val bass = 0.3 * sin(2 * PI * 55 * t)
            val click = if (i % (rate / 2) < 200) 0.5 else 0.0
            data.putShort(((voice + bass) * 16_000).toInt().toShort())
            data.putShort(((voice + click) * 16_000).toInt().toShort())
        }
        RandomAccessFile(file, "rw").use { out ->
            out.setLength(0)
            val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            header.put("RIFF".toByteArray()).putInt(36 + frames * 4).put("WAVE".toByteArray())
            header.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(2).putInt(rate)
                .putInt(rate * 4).putShort(4).putShort(16)
            header.put("data".toByteArray()).putInt(frames * 4)
            out.write(header.array())
            out.write(data.array())
        }
    }

    private fun log(message: String) = Log.i("KaraokeMasksTest", message)

    private companion object {
        const val SECONDS = 45
    }
}
