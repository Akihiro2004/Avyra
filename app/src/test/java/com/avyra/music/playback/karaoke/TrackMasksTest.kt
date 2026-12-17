package com.avyra.music.playback.karaoke

import com.avyra.music.playback.karaoke.TrackMasks.Companion.EDGE_SECONDS
import com.avyra.music.playback.karaoke.TrackMasks.Companion.STEP_SECONDS
import com.avyra.music.playback.karaoke.TrackMasks.Window
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackMasksTest {
    private val bins = StemSeparator.BINS

    /** A full segment's frames: a window runs ~7.85 s, a little past the next one's start. */
    private val frames = 338

    private fun cells() = ByteArray(StemSeparator.STEMS * StemSeparator.CHANNELS * bins * frames)

    /** A window whose every share holds [value], tagging which window answered. */
    private fun window(index: Int, value: Int = index + 1, start: Double = index * STEP_SECONDS) =
        Window(start, StemSeparator.Stems(cells().also { it.fill(value.toByte()) }, frames))

    /** Only the clean pass, as on a phone whose fast pass can't run. */
    private fun cleanOnly(clean: (Int) -> TrackMasks.Result) = TrackMasks({ TrackMasks.Result.Failed }, clean)

    private fun answer(masks: TrackMasks, seconds: Double, rate: Int = 44_100): Int? {
        val into = FloatArray(StemSeparator.STEMS * bins)
        if (!masks.sharesAt((seconds * rate).toLong(), rate, 0, into)) return null
        return (into[0] * 255 + 0.5f).toInt()
    }

    @Test
    fun `works out the window the playhead is in and the two after, and nothing past the end`() {
        val asked = mutableListOf<Int>()
        val masks = cleanOnly { index -> asked += index; if (index < 3) TrackMasks.Result.Ready(window(index)) else TrackMasks.Result.PastEnd }
        repeat(6) { masks.step() }
        assertEquals(listOf(0, 1, 2), asked)
        masks.playheadAt(25.0)
        repeat(4) { masks.step() }
        assertEquals(listOf(0, 1, 2, 3), asked)
    }

    @Test
    fun `reads a window's middle and hands over a moment into the overlap`() {
        val masks = cleanOnly { index -> TrackMasks.Result.Ready(window(index)) }
        repeat(3) { masks.step() }
        assertEquals(1, answer(masks, 5.0))
        assertEquals(1, answer(masks, STEP_SECONDS + EDGE_SECONDS - 0.1))
        assertEquals(2, answer(masks, STEP_SECONDS + EDGE_SECONDS + 0.1))
    }

    @Test
    fun `lets go of windows behind the playhead`() {
        val masks = cleanOnly { index -> TrackMasks.Result.Ready(window(index)) }
        repeat(3) { masks.step() }
        masks.playheadAt(45.0)
        repeat(3) { masks.step() }
        assertEquals(null, answer(masks, 5.0))
        assertEquals(7, answer(masks, 45.0))
    }

    @Test
    fun `waits for audio not on disk yet, and gives up on a model that fails`() {
        var cached = false
        val masks = cleanOnly { index ->
            if (!cached) TrackMasks.Result.NotYet else TrackMasks.Result.Ready(window(index))
        }
        masks.step()
        assertFalse(masks.ready)
        cached = true
        masks.step()
        assertTrue(masks.ready)

        val broken = cleanOnly { TrackMasks.Result.Failed }
        repeat(2) { broken.step() }
        assertTrue(broken.failed)
    }

    @Test
    fun `follows a window's real start and maps bins across sample rates`() {
        // The decoder landed 0.5 s early; frame 0 is at 0.5 s of track time. Stem 0, channel 0.
        val cells = cells().also { m ->
            for (b in 0 until bins) m[b * frames + 0] = (b % 200).toByte()
        }
        val masks = cleanOnly { TrackMasks.Result.Ready(Window(0.5, StemSeparator.Stems(cells, frames))) }
        repeat(2) { masks.step() }
        val into = FloatArray(StemSeparator.STEMS * bins)
        assertTrue(masks.sharesAt(24_000, 48_000, 0, into))
        // Sink bin 1000 at 48 kHz is model bin round(1000 * 48000 / 44100) = 1088.
        assertEquals(1088 % 200 / 255f, into[1000], 1e-6f)
    }

    /** A fast window from [index] on, ~22.3 s long, every cell [voice]. */
    private fun fastWindow(index: Int, voice: Int) = Window(
        index * STEP_SECONDS,
        com.avyra.music.playback.smart.VocalTracker.VocalMask(
            ByteArray(StemSeparator.CHANNELS * bins * 960).also { it.fill(voice.toByte()) }, 960, bins,
        ),
    )

    @Test
    fun `starts on the fast pass, then cleans ahead of the playhead`() {
        val fastAsked = mutableListOf<Int>()
        val cleanAsked = mutableListOf<Int>()
        val masks = TrackMasks(
            { index ->
                fastAsked += index
                if (index < 6) TrackMasks.Result.Ready(fastWindow(index, 51), count = 3) else TrackMasks.Result.PastEnd
            },
            { index -> cleanAsked += index; TrackMasks.Result.Ready(window(index, value = 200)) },
        )
        masks.step()
        // One fast run covers the playhead's window and the two after it.
        assertEquals(listOf(0), fastAsked)
        assertTrue(masks.ready)
        val into = FloatArray(StemSeparator.STEMS * bins)
        assertTrue(masks.sharesAt(5L * 44_100, 44_100, 0, into))
        assertEquals(51 / 255f, into[StemSeparator.VOCALS * bins], 1e-6f)
        assertEquals((1f - 51 / 255f) / 3f, into[StemSeparator.DRUMS * bins], 1e-6f)

        // Then the rest of the song on the fast pass, then clean from the playhead on.
        repeat(5) { masks.step() }
        assertEquals(listOf(0, 3, 6), fastAsked)
        assertEquals(listOf(0, 1, 2), cleanAsked)
        // Clean replaces fast, the overlap included.
        assertEquals(200, answer(masks, 5.0))
        assertEquals(200, answer(masks, STEP_SECONDS + 0.1))
    }

    @Test
    fun `keeps cutting with the fast pass when the clean one can't run`() {
        val masks = TrackMasks(
            { index -> TrackMasks.Result.Ready(fastWindow(index, 10), count = 3) },
            { TrackMasks.Result.Failed },
        )
        repeat(3) { masks.step() }
        assertFalse(masks.failed)
        assertEquals(10, (run {
            val into = FloatArray(StemSeparator.STEMS * bins)
            assertTrue(masks.sharesAt(20L * 44_100, 44_100, 0, into))
            into[StemSeparator.VOCALS * bins] * 255 + 0.5f
        }).toInt())
    }

    @Test
    fun `a seek lands on the fast pass at once, and a kept clean window comes back`() {
        val masks = TrackMasks(
            { index -> if (index < 9) TrackMasks.Result.Ready(fastWindow(index, 30), count = 3) else TrackMasks.Result.PastEnd },
            { TrackMasks.Result.NotYet },
            { index -> if (index == 1) TrackMasks.Result.Ready(window(1, value = 200), saved = true) else null },
        )
        repeat(8) { masks.step() }
        // Forward to 50 s: covered without any more work.
        masks.playheadAt(50.0)
        assertTrue(masks.ready)
        // Back to the start: the fast pass is still there, and window 1's kept clean copy is read back first.
        masks.playheadAt(8.0)
        assertTrue(masks.ready)
        masks.step()
        assertEquals(200, answer(masks, 8.0))
    }

    @Test
    fun `a strong phone starts on SCNet and fills the rest of the song with the fast pass`() {
        val order = mutableListOf<String>()
        val masks = TrackMasks(
            { index ->
                order += "fast $index"
                if (index < 9) TrackMasks.Result.Ready(fastWindow(index, 30), count = 3) else TrackMasks.Result.PastEnd
            },
            { index -> order += "clean $index"; TrackMasks.Result.Ready(window(index, value = 200)) },
            cleanFirst = { true },
        )
        repeat(7) { masks.step() }
        assertEquals(listOf("clean 0", "clean 1", "clean 2", "fast 3", "fast 6", "fast 9"), order)
        assertEquals(200, answer(masks, 1.0))
    }

    @Test
    fun `a strong phone takes the fast pass while SCNet can't run yet`() {
        val fastAsked = mutableListOf<Int>()
        val masks = TrackMasks(
            { index -> fastAsked += index; TrackMasks.Result.Ready(fastWindow(index, 30), count = 3) },
            { TrackMasks.Result.NotYet },
            cleanFirst = { true },
        )
        // SCNet's model still fetching: the playhead is cut by the fast pass anyway.
        masks.step()
        assertEquals(listOf(0), fastAsked)
        assertTrue(masks.ready)
    }
}
