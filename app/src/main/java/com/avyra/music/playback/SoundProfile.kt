package com.avyra.music.playback

/**
 * One tap that sets the whole sound: an EQ curve plus the five effects.
 *
 * The equaliser presets ([EqualizerPreset]) only shape frequency; a profile is
 * the "make it sound like this" level above them — what a desktop enhancer
 * calls a preset — and is what the row of chips on the Sound page applies.
 * Effect amounts are on the 0–10 scale the sliders use.
 *
 * Whether a profile is "the one in force" is worked out from the settings
 * rather than stored ([matching]), so nudging any slider afterwards simply
 * makes no chip selected instead of leaving a stale one lit.
 */
enum class SoundProfile(
    val bands: List<Float>,
    val clarity: Int,
    val bass: Int,
    val ambience: Int,
    val surround: Int,
    val boost: Int,
) {
    NATURAL(EqualizerPreset.FLAT.bands, 0, 0, 0, 0, 0),
    SIGNATURE(listOf(2f, 1.5f, 0.5f, 0f, 0f, 0f, 0.5f, 1f, 1.5f, 1.5f), 3, 3, 1, 4, 2),
    BASS_BOOST(EqualizerPreset.BASS_BOOST.bands, 1, 6, 0, 3, 3),
    VOCAL(EqualizerPreset.VOCAL.bands, 4, 0, 1, 2, 2),
    PARTY(EqualizerPreset.ELECTRONIC.bands, 3, 5, 0, 6, 4),
    ROCK(EqualizerPreset.ROCK.bands, 3, 2, 1, 4, 3),
    HIP_HOP(EqualizerPreset.HIP_HOP.bands, 2, 6, 0, 3, 3),
    POP(EqualizerPreset.POP.bands, 3, 2, 1, 4, 2),
    ACOUSTIC(EqualizerPreset.ACOUSTIC.bands, 3, 1, 3, 3, 1),
    CLASSICAL(EqualizerPreset.CLASSICAL.bands, 2, 0, 4, 5, 0),
    PODCAST(EqualizerPreset.SPOKEN_WORD.bands, 4, 0, 0, 0, 5),
    LATE_NIGHT(EqualizerPreset.LATE_NIGHT.bands, 1, 2, 0, 2, 6),
    SMALL_SPEAKERS(EqualizerPreset.SMALL_SPEAKERS.bands, 2, 7, 0, 2, 5),
    ;

    fun matches(
        bands: List<Float>,
        clarity: Int,
        bass: Int,
        ambience: Int,
        surround: Int,
        boost: Int,
    ): Boolean =
        this.clarity == clarity && this.bass == bass && this.ambience == ambience &&
            this.surround == surround && this.boost == boost &&
            this.bands.size == bands.size &&
            this.bands.indices.all { kotlin.math.abs(this.bands[it] - bands[it]) < 0.05f }

    companion object {
        fun matching(
            bands: List<Float>,
            clarity: Int,
            bass: Int,
            ambience: Int,
            surround: Int,
            boost: Int,
        ): SoundProfile? = entries.firstOrNull { it.matches(bands, clarity, bass, ambience, surround, boost) }
    }
}
