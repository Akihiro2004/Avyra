package com.avyra.music.playback

import com.avyra.music.playback.audio.AudioBlock
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Avyra's sound effects, after the equaliser: Clarity, Bass, Ambience and
 * Dynamic Boost — the enhancer set a desktop "sound booster" offers, each a
 * 0–10 amount. (Surround is the [SpatialAudioProcessor] stage before the EQ.)
 *
 * Written from the textbook forms rather than anybody's product:
 *
 * - **Clarity** is a harmonic exciter. The top of the spectrum (above ~3 kHz)
 *   is split off, driven through a soft saturator that grows harmonics an
 *   octave and more above it, and mixed back in under the dry signal. Detail
 *   and air come forward without the harshness a plain treble lift has,
 *   because what is added is new harmonic content rather than more of the
 *   hiss that is already there.
 * - **Bass** is a low shelf at 90 Hz plus "virtual bass": the band under
 *   120 Hz is saturated to grow its harmonics in the 150–400 Hz range, which
 *   the ear reads as the fundamental (the missing-fundamental effect). That is
 *   what lets a phone speaker that cannot move air at 50 Hz still sound like
 *   it has a bottom end. A 22 Hz high-pass keeps the shelf from feeding
 *   subsonic energy into the driver.
 * - **Ambience** is a small stereo room: Schroeder–Moorer comb and all-pass
 *   network in the layout of Jezar's public-domain Freeverb, tuned short and
 *   damped, mixed in low. It puts space around a dry studio mix rather than
 *   making it sound like a cathedral.
 * - **Dynamic Boost** is a soft-knee compressor with automatic make-up, linked
 *   across channels: quiet passages come up, loud ones stay where they were.
 *   Its overs, like the equaliser's, are caught by the limiter at the end of
 *   the chain — see [isShaping].
 *
 * Every amount glides to its target, and an effect at zero is not run at all,
 * so with everything off a block leaves this stage untouched.
 */
class SoundEffectsProcessor {

    /** The four amounts, 0..1. Swapped whole from the settings thread. */
    class Amounts(val clarity: Float, val bass: Float, val ambience: Float, val boost: Float) {
        val isOff: Boolean get() = clarity <= 0f && bass <= 0f && ambience <= 0f && boost <= 0f

        companion object {
            val OFF = Amounts(0f, 0f, 0f, 0f)
        }
    }

    @Volatile
    private var target: Amounts = Amounts.OFF

    /** Aims the effects. Any thread; read at the next sub-block. */
    fun setAmounts(enabled: Boolean, amounts: Amounts) {
        target = if (enabled) amounts else Amounts.OFF
    }

    /** Whether the last block came out altered, so the end-of-chain limiter stays on. */
    var isShaping: Boolean = false
        private set

    private var sampleRate = 0
    private var channels = 0

    private var clarity = 0f
    private var bass = 0f
    private var ambience = 0f
    private var boost = 0f

    // ---- Filters -------------------------------------------------------------

    private val clarityHp = Biquad()
    private val bassShelf = Biquad()
    private val subsonic = Biquad()
    private val bassLp = Biquad()
    private val harmonicHp = Biquad()
    private var bassShelfDb = Float.NaN

    // ---- Ambience ------------------------------------------------------------

    private val combL = Array(COMB_TUNING.size) { Comb() }
    private val combR = Array(COMB_TUNING.size) { Comb() }
    private val allpassL = Array(ALLPASS_TUNING.size) { Allpass() }
    private val allpassR = Array(ALLPASS_TUNING.size) { Allpass() }

    // ---- Dynamic Boost -------------------------------------------------------

    private var envelope = 0f
    private var attackCoef = 0f
    private var releaseCoef = 0f
    private var boostGain = 1f

    fun configure(sampleRate: Int, channelCount: Int) {
        this.sampleRate = sampleRate
        this.channels = channelCount
        if (sampleRate <= 0 || channelCount <= 0) return
        clarityHp.setup(channelCount)
        clarityHp.highPass(sampleRate, CLARITY_HZ, 0.707f)
        bassShelf.setup(channelCount)
        bassShelfDb = Float.NaN
        subsonic.setup(channelCount)
        subsonic.highPass(sampleRate, SUBSONIC_HZ, 0.707f)
        bassLp.setup(1)
        bassLp.lowPass(sampleRate, VIRTUAL_BASS_HZ, 0.707f)
        harmonicHp.setup(1)
        harmonicHp.highPass(sampleRate, HARMONIC_FLOOR_HZ, 0.707f)
        val scale = sampleRate / 44_100f
        COMB_TUNING.forEachIndexed { i, n ->
            combL[i].setup((n * scale).toInt())
            combR[i].setup(((n + STEREO_SPREAD) * scale).toInt())
        }
        ALLPASS_TUNING.forEachIndexed { i, n ->
            allpassL[i].setup((n * scale).toInt())
            allpassR[i].setup(((n + STEREO_SPREAD) * scale).toInt())
        }
        attackCoef = coefficient(ATTACK_SECONDS)
        releaseCoef = coefficient(RELEASE_SECONDS)
        reset()
    }

    /** Forgets every tail and envelope: after a seek there is nothing to be continuous with. */
    fun reset() {
        clarityHp.clear(); bassShelf.clear(); subsonic.clear(); bassLp.clear(); harmonicHp.clear()
        combL.forEach { it.clear() }; combR.forEach { it.clear() }
        allpassL.forEach { it.clear() }; allpassR.forEach { it.clear() }
        envelope = 0f
        boostGain = 1f
        val t = target
        clarity = t.clarity; bass = t.bass; ambience = t.ambience; boost = t.boost
    }

    fun process(block: AudioBlock) {
        val frames = block.frameCount
        val ch = block.channelCount
        if (frames == 0 || sampleRate <= 0 || ch != channels) return
        val t = target
        if (t.isOff && clarity < SETTLED && bass < SETTLED && ambience < SETTLED && boost < SETTLED) {
            isShaping = false
            return
        }
        isShaping = true
        val s = block.samples
        var offset = 0
        while (offset < frames) {
            val n = min(SUB_BLOCK, frames - offset)
            clarity = glide(clarity, t.clarity)
            bass = glide(bass, t.bass)
            ambience = glide(ambience, t.ambience)
            boost = glide(boost, t.boost)
            updateBassShelf()

            val doClarity = clarity >= SETTLED
            val doBass = bass >= SETTLED
            val doAmbience = ambience >= SETTLED && ch <= 2
            val doBoost = boost >= SETTLED

            val clarityMix = clarity * CLARITY_MAX_MIX
            val clarityDrive = 1f + clarity * CLARITY_MAX_DRIVE
            val harmonicMix = bass * VIRTUAL_BASS_MAX_MIX
            val wet = ambience * AMBIENCE_MAX_WET

            // Dynamic Boost's static curve, read once per sub-block.
            val threshold = BOOST_THRESHOLD_TOP_DB - boost * BOOST_THRESHOLD_RANGE_DB
            val ratio = 1f + boost * BOOST_MAX_EXTRA_RATIO
            val makeupDb = -threshold * (1f - 1f / ratio) * BOOST_MAKEUP_FRACTION

            for (f in 0 until n) {
                val base = (offset + f) * ch

                // Bass: shelf + subsonic per channel, harmonics from the mono sum.
                var harmonics = 0f
                if (doBass) {
                    var mono = 0f
                    for (c in 0 until ch) mono += s[base + c]
                    mono /= ch
                    val low = bassLp.process(0, mono)
                    val driven = softClip(low * VIRTUAL_BASS_DRIVE) / VIRTUAL_BASS_DRIVE
                    harmonics = harmonicHp.process(0, driven - low) * harmonicMix
                }

                var peak = 0f
                for (c in 0 until ch) {
                    var x = s[base + c]
                    if (doClarity) {
                        val high = clarityHp.process(c, x)
                        x += softClip(high * clarityDrive) * clarityMix
                    }
                    if (doBass) {
                        x = bassShelf.process(c, x)
                        x = subsonic.process(c, x)
                        x += harmonics
                    }
                    s[base + c] = x
                    val a = abs(x)
                    if (a > peak) peak = a
                }

                if (doAmbience) {
                    val inL = s[base]
                    val inR = if (ch == 2) s[base + 1] else inL
                    val input = (inL + inR) * REVERB_INPUT_GAIN
                    var outL = 0f
                    var outR = 0f
                    for (i in combL.indices) {
                        outL += combL[i].process(input, REVERB_FEEDBACK, REVERB_DAMP)
                        outR += combR[i].process(input, REVERB_FEEDBACK, REVERB_DAMP)
                    }
                    for (i in allpassL.indices) {
                        outL = allpassL[i].process(outL)
                        outR = allpassR[i].process(outR)
                    }
                    if (ch == 2) {
                        s[base] = inL + (outL * REVERB_WET1 + outR * REVERB_WET2) * wet
                        s[base + 1] = inR + (outR * REVERB_WET1 + outL * REVERB_WET2) * wet
                    } else {
                        s[base] = inL + (outL + outR) * 0.5f * wet
                    }
                }

                if (doBoost) {
                    val coef = if (peak > envelope) attackCoef else releaseCoef
                    envelope += (peak - envelope) * coef
                    if (f % GAIN_STRIDE == 0) {
                        val levelDb = if (envelope > 1e-6f) 20f * log10(envelope) else -120f
                        val gainDb = compressorGainDb(levelDb, threshold, ratio) + makeupDb
                        val wanted = 10f.pow(gainDb / 20f)
                        boostGain += (wanted - boostGain) * BOOST_GAIN_SMOOTH
                    }
                    for (c in 0 until ch) s[base + c] *= boostGain
                }
            }
            offset += n
        }
    }

    private fun updateBassShelf() {
        val db = bass * BASS_SHELF_MAX_DB
        if (abs(db - bassShelfDb) < 0.02f) return
        bassShelfDb = db
        bassShelf.lowShelf(sampleRate, BASS_SHELF_HZ, db, 0.707f)
    }

    private fun coefficient(seconds: Float): Float =
        (1.0 - exp(-1.0 / (seconds * sampleRate))).toFloat()

    companion object {
        private const val SUB_BLOCK = 64
        private const val GLIDE = 0.06f
        private const val SETTLED = 0.002f

        private fun glide(current: Float, target: Float): Float {
            val next = current + (target - current) * GLIDE
            return if (abs(next - target) < 0.0005f) target else next
        }

        /** Odd-symmetric, never past ±1, unity slope at zero. */
        private fun softClip(x: Float): Float = x / (1f + abs(x))

        /** Soft-knee downward compression above [threshold], in dB of gain change. */
        internal fun compressorGainDb(levelDb: Float, threshold: Float, ratio: Float): Float {
            val over = levelDb - threshold
            val halfKnee = BOOST_KNEE_DB / 2f
            return when {
                over <= -halfKnee -> 0f
                over >= halfKnee -> -over * (1f - 1f / ratio)
                else -> {
                    val x = over + halfKnee
                    -(1f - 1f / ratio) * x * x / (2f * BOOST_KNEE_DB)
                }
            }
        }

        // Clarity
        private const val CLARITY_HZ = 3_000f
        private const val CLARITY_MAX_MIX = 0.32f
        private const val CLARITY_MAX_DRIVE = 9f

        // Bass
        private const val BASS_SHELF_HZ = 90f
        private const val BASS_SHELF_MAX_DB = 9f
        private const val SUBSONIC_HZ = 22f
        private const val VIRTUAL_BASS_HZ = 120f
        private const val HARMONIC_FLOOR_HZ = 140f
        private const val VIRTUAL_BASS_DRIVE = 6f
        private const val VIRTUAL_BASS_MAX_MIX = 1.6f

        // Ambience (Freeverb's tunings at 44.1 kHz, shortened set)
        private val COMB_TUNING = intArrayOf(1116, 1188, 1277, 1356)
        private val ALLPASS_TUNING = intArrayOf(556, 441)
        private const val STEREO_SPREAD = 23
        private const val REVERB_INPUT_GAIN = 0.015f
        private const val REVERB_FEEDBACK = 0.74f
        private const val REVERB_DAMP = 0.35f
        private const val REVERB_WET1 = 0.85f
        private const val REVERB_WET2 = 0.15f
        private const val AMBIENCE_MAX_WET = 1.6f

        // Dynamic Boost
        private const val BOOST_THRESHOLD_TOP_DB = -6f
        private const val BOOST_THRESHOLD_RANGE_DB = 18f
        private const val BOOST_MAX_EXTRA_RATIO = 2f
        private const val BOOST_KNEE_DB = 8f
        private const val BOOST_MAKEUP_FRACTION = 0.6f
        private const val ATTACK_SECONDS = 0.008f
        private const val RELEASE_SECONDS = 0.18f
        private const val GAIN_STRIDE = 16
        private const val BOOST_GAIN_SMOOTH = 0.35f
    }
}

/** RBJ cookbook biquad, transposed direct form II, one state pair per channel. */
internal class Biquad {
    private var b0 = 1f
    private var b1 = 0f
    private var b2 = 0f
    private var a1 = 0f
    private var a2 = 0f
    private var z1 = FloatArray(0)
    private var z2 = FloatArray(0)

    fun setup(channels: Int) {
        if (z1.size != channels) {
            z1 = FloatArray(channels)
            z2 = FloatArray(channels)
        }
    }

    fun clear() {
        z1.fill(0f)
        z2.fill(0f)
    }

    fun process(channel: Int, x: Float): Float {
        val y = b0 * x + z1[channel]
        z1[channel] = b1 * x - a1 * y + z2[channel]
        z2[channel] = b2 * x - a2 * y
        if (abs(z1[channel]) < 1e-15f) z1[channel] = 0f
        if (abs(z2[channel]) < 1e-15f) z2[channel] = 0f
        return y
    }

    fun lowPass(rate: Int, hz: Float, q: Float) {
        val w = 2.0 * PI * hz / rate
        val alpha = sin(w) / (2 * q)
        val c = cos(w)
        set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha)
    }

    fun highPass(rate: Int, hz: Float, q: Float) {
        val w = 2.0 * PI * hz / rate
        val alpha = sin(w) / (2 * q)
        val c = cos(w)
        set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha)
    }

    fun lowShelf(rate: Int, hz: Float, gainDb: Float, q: Float) {
        val a = 10.0.pow(gainDb / 40.0)
        val w = 2.0 * PI * hz / rate
        val c = cos(w)
        val alpha = sin(w) / (2 * q)
        val beta = 2 * sqrt(a) * alpha
        set(
            a * ((a + 1) - (a - 1) * c + beta),
            2 * a * ((a - 1) - (a + 1) * c),
            a * ((a + 1) - (a - 1) * c - beta),
            (a + 1) + (a - 1) * c + beta,
            -2 * ((a - 1) + (a + 1) * c),
            (a + 1) + (a - 1) * c - beta,
        )
    }

    private fun set(nb0: Double, nb1: Double, nb2: Double, na0: Double, na1: Double, na2: Double) {
        b0 = (nb0 / na0).toFloat()
        b1 = (nb1 / na0).toFloat()
        b2 = (nb2 / na0).toFloat()
        a1 = (na1 / na0).toFloat()
        a2 = (na2 / na0).toFloat()
    }
}

/** Freeverb's lowpass-feedback comb. */
private class Comb {
    private var buffer = FloatArray(1)
    private var index = 0
    private var store = 0f

    fun setup(length: Int) {
        if (buffer.size != length.coerceAtLeast(1)) buffer = FloatArray(length.coerceAtLeast(1))
        clear()
    }

    fun clear() {
        buffer.fill(0f)
        index = 0
        store = 0f
    }

    fun process(input: Float, feedback: Float, damp: Float): Float {
        val out = buffer[index]
        store = out * (1f - damp) + store * damp
        if (abs(store) < 1e-15f) store = 0f
        buffer[index] = input + store * feedback
        if (++index >= buffer.size) index = 0
        return out
    }
}

/** Freeverb's all-pass, fixed 0.5 feedback. */
private class Allpass {
    private var buffer = FloatArray(1)
    private var index = 0

    fun setup(length: Int) {
        if (buffer.size != length.coerceAtLeast(1)) buffer = FloatArray(length.coerceAtLeast(1))
        clear()
    }

    fun clear() {
        buffer.fill(0f)
        index = 0
    }

    fun process(input: Float): Float {
        val buffered = buffer[index]
        val out = buffered - input
        buffer[index] = input + buffered * 0.5f
        if (++index >= buffer.size) index = 0
        return out
    }
}
