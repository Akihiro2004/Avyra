package com.avyra.music.playback

/**
 * The manual tab's starting points, one gain per centre in
 * [EqLayout.MANUAL_BANDS_HZ] (31 Hz to 16 kHz, an octave apart).
 *
 * Written for this equaliser rather than copied from anyone else's: the two
 * ends are shelves rather than bells ([FilterKind]), so a borrowed table would
 * not describe the same curve even with the numbers transcribed correctly.
 * They are deliberately modest — nothing reaches the ±12 dB the sliders allow,
 * because a preset is a place to start from and every decibel of boost costs
 * headroom, half of it taken back by [EqCurve.preampDb] and the rest left to
 * [PeakLimiter].
 *
 * [CUSTOM] carries no gains. It is what the tab reports once a slider has been
 * moved, so the row stops naming a preset the bands no longer match.
 */
enum class EqualizerPreset(vararg val bandsDb: Float) {
    FLAT(0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f),
    ACOUSTIC(2.5f, 2.5f, 2f, 1f, 0.5f, 0.5f, 1.5f, 2f, 2f, 1.5f),
    BASS_BOOST(6f, 5.5f, 4.5f, 2.5f, 0.5f, 0f, 0f, 0f, 0f, 0f),
    BASS_CUT(-6f, -5.5f, -4.5f, -2.5f, -0.5f, 0f, 0f, 0f, 0f, 0f),
    VOCAL(-2.5f, -2f, -1f, 0.5f, 2f, 3f, 3f, 2f, 0.5f, -0.5f),
    TREBLE_BOOST(0f, 0f, 0f, 0f, 0f, 0.5f, 1.5f, 3f, 4.5f, 5.5f),
    TREBLE_CUT(0f, 0f, 0f, 0f, 0f, -0.5f, -1.5f, -3f, -4.5f, -5.5f),
    LOUDNESS(5.5f, 4.5f, 2.5f, 0f, -1f, -1f, 0f, 1.5f, 3.5f, 4.5f),
    SPOKEN_WORD(-5f, -4f, -2f, 0.5f, 2.5f, 3.5f, 3.5f, 2f, 0f, -2f),
    POP(-1f, 0.5f, 2f, 3f, 2f, 0f, -0.5f, 0f, 1f, 1.5f),
    ELECTRONIC(5f, 4.5f, 2f, 0f, -1f, 0.5f, 1f, 2.5f, 3.5f, 4f),
    ROCK(4.5f, 3.5f, 2f, -0.5f, -1.5f, -1f, 1f, 2.5f, 3.5f, 3.5f),
    HIP_HOP(6f, 5f, 3f, 1f, -0.5f, -0.5f, 0.5f, 1f, 2f, 2.5f),
    JAZZ(3f, 2.5f, 1.5f, 1f, -0.5f, -0.5f, 0.5f, 1.5f, 2f, 2.5f),
    CLASSICAL(3f, 2.5f, 2f, 1f, 0f, 0f, 0.5f, 1.5f, 2.5f, 3f),
    SMALL_SPEAKERS(1f, 3.5f, 4.5f, 3f, 1f, 0f, -0.5f, -1f, -1.5f, -2f),
    LATE_NIGHT(2.5f, 2f, 1f, 0.5f, 1f, 1.5f, 1f, -0.5f, -2f, -3f),
    CUSTOM,
    ;

    val bands: List<Float> get() = bandsDb.toList()

    companion object {
        /**
         * The preset whose curve these bands are, or [CUSTOM] if they are
         * nobody's. Lets a restored backup name what it restored, and lets a
         * slider dragged back to where it started stop saying "Custom".
         */
        fun matching(bandsDb: List<Float>): EqualizerPreset = entries.firstOrNull { preset ->
            preset != CUSTOM && preset.bandsDb.size == bandsDb.size &&
                preset.bandsDb.indices.all { kotlin.math.abs(preset.bandsDb[it] - bandsDb[it]) < 0.05f }
        } ?: CUSTOM
    }
}
