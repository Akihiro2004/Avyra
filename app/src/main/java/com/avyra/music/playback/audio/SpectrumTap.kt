package com.avyra.music.playback.audio

/**
 * What the listener is hearing, for the equaliser screen's analyser.
 *
 * The audible sink's DSP chain copies its finished output in here, downmixed
 * to mono, and the screen reads the most recent window to draw a spectrum.
 * Nothing is copied unless [listening] — the screen sets it while it is on
 * display — so the audio thread pays for this only while someone is looking.
 *
 * Deliberately unsynchronised: a torn read is one frame of a visualiser drawn
 * from two neighbouring windows, which nobody can see, and a lock on the audio
 * thread for a picture is the wrong trade.
 */
object SpectrumTap {
    const val SIZE = 4096

    @Volatile
    var listening: Boolean = false

    @Volatile
    var sampleRate: Int = 44_100
        private set

    /** When the last block arrived, so a paused player's spectrum can fall away. */
    @Volatile
    var lastWriteNanos: Long = 0L
        private set

    private val ring = FloatArray(SIZE)

    @Volatile
    private var write = 0

    fun push(block: AudioBlock, rate: Int) {
        if (!listening) return
        val frames = block.frameCount
        val ch = block.channelCount
        if (frames == 0 || ch == 0) return
        sampleRate = rate
        val s = block.samples
        var w = write
        val scale = 1f / ch
        for (f in 0 until frames) {
            var sum = 0f
            val base = f * ch
            for (c in 0 until ch) sum += s[base + c]
            ring[w] = sum * scale
            w = (w + 1) and (SIZE - 1)
        }
        write = w
        lastWriteNanos = System.nanoTime()
    }

    /** The newest [out].size samples, oldest first. */
    fun snapshot(out: FloatArray) {
        val n = out.size.coerceAtMost(SIZE)
        var r = (write - n) and (SIZE - 1)
        for (i in 0 until n) {
            out[i] = ring[r]
            r = (r + 1) and (SIZE - 1)
        }
    }
}
