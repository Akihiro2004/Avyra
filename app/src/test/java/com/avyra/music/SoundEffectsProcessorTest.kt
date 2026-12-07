package com.avyra.music

import com.avyra.music.playback.SoundEffectsProcessor
import com.avyra.music.playback.audio.AudioBlock
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.sqrt

class SoundEffectsProcessorTest {

    private val rate = 48_000
    private val frames = 1_024

    private fun sineBlock(hz: Double, amplitude: Float, start: Int): AudioBlock {
        val block = AudioBlock(channelCount = 2, capacityFrames = frames)
        block.setFrameCount(frames)
        for (f in 0 until frames) {
            val v = (amplitude * sin(2 * PI * hz * (start + f) / rate)).toFloat()
            block.samples[f * 2] = v
            block.samples[f * 2 + 1] = v
        }
        return block
    }

    private fun run(amounts: SoundEffectsProcessor.Amounts, hz: Double, amplitude: Float): Pair<Double, Double> {
        val fx = SoundEffectsProcessor()
        fx.configure(rate, 2)
        fx.setAmounts(true, amounts)
        var inRms = 0.0
        var outRms = 0.0
        // Two seconds, measured over the last half so glides and envelopes have settled.
        val blocks = 2 * rate / frames
        for (b in 0 until blocks) {
            val block = sineBlock(hz, amplitude, b * frames)
            val dry = block.samples.copyOf()
            fx.process(block)
            block.samples.forEach { assertTrue("output must stay finite and sane", it.isFinite() && kotlin.math.abs(it) < 4f) }
            if (b >= blocks / 2) {
                for (i in 0 until frames * 2) {
                    inRms += dry[i] * dry[i]
                    outRms += block.samples[i] * block.samples[i]
                }
            }
        }
        return sqrt(inRms) to sqrt(outRms)
    }

    @Test
    fun `everything off leaves the block untouched`() {
        val fx = SoundEffectsProcessor()
        fx.configure(rate, 2)
        fx.setAmounts(true, SoundEffectsProcessor.Amounts.OFF)
        val block = sineBlock(440.0, 0.5f, 0)
        val dry = block.samples.copyOf()
        fx.process(block)
        assertArrayEquals(dry, block.samples, 0f)
    }

    @Test
    fun `bass lifts a low tone`() {
        val (input, output) = run(SoundEffectsProcessor.Amounts(0f, 1f, 0f, 0f), 60.0, 0.2f)
        assertTrue("bass at 10 should raise 60 Hz (in=$input out=$output)", output > input * 1.6)
    }

    @Test
    fun `clarity adds to the top and leaves the low end alone`() {
        val (highIn, highOut) = run(SoundEffectsProcessor.Amounts(1f, 0f, 0f, 0f), 6_000.0, 0.2f)
        assertTrue("clarity should add energy at 6 kHz", highOut > highIn * 1.05)
        val (lowIn, lowOut) = run(SoundEffectsProcessor.Amounts(1f, 0f, 0f, 0f), 100.0, 0.2f)
        assertTrue("clarity should not touch 100 Hz much", lowOut < lowIn * 1.03)
    }

    @Test
    fun `dynamic boost raises a quiet passage`() {
        val (input, output) = run(SoundEffectsProcessor.Amounts(0f, 0f, 0f, 1f), 1_000.0, 0.05f)
        assertTrue("a -26 dBFS tone should come up (in=$input out=$output)", output > input * 1.5)
    }

    @Test
    fun `ambience adds a quiet tail without swamping the track`() {
        val (input, output) = run(SoundEffectsProcessor.Amounts(0f, 0f, 1f, 0f), 500.0, 0.3f)
        assertTrue("ambience should change the signal", output != input)
        assertTrue("ambience at 10 should stay within +6 dB of dry (in=$input out=$output)", output < input * 2.0)
    }
}
