package com.avyra.music.ui.player

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.avyra.music.R
import com.avyra.music.data.settings.AppSettings
import com.avyra.music.data.settings.EqualizerMode
import com.avyra.music.playback.EqLayout
import com.avyra.music.playback.SoundProfile
import com.avyra.music.playback.manualCurve
import com.avyra.music.playback.toneCurve
import com.avyra.music.ui.components.IosSwitch
import com.avyra.music.ui.haptics.Haptic
import com.avyra.music.ui.haptics.rememberHaptics
import com.avyra.music.ui.icons.SfIcons
import com.avyra.music.ui.screens.EffectSlider
import com.avyra.music.ui.screens.ProfileChips
import com.avyra.music.ui.screens.SettingsTint
import com.avyra.music.ui.screens.SoundGraph
import com.avyra.music.ui.screens.soundProfileLabel
import dev.chrisbanes.haze.HazeState

/**
 * The Sound page, cut down to what is worth reaching for mid-song and opened
 * from the capsule under the player: the master switch, the live graph, the
 * profiles and the five effects, with the full equaliser one row away.
 *
 * Drawn on the player's dark glass, so the shared controls are given a
 * white-on-glass palette rather than the page's own.
 */
@Composable
internal fun PlayerSoundSheet(
    hazeState: HazeState,
    onDismiss: () -> Unit,
    onOpenEqualizer: () -> Unit,
) {
    val haptics = rememberHaptics()
    val enabled by AppSettings.equalizerEnabled.collectAsStateWithLifecycle()
    val mode by AppSettings.equalizerMode.collectAsStateWithLifecycle()
    val bands by AppSettings.equalizerBands.collectAsStateWithLifecycle()
    val toneX by AppSettings.equalizerToneX.collectAsStateWithLifecycle()
    val toneY by AppSettings.equalizerToneY.collectAsStateWithLifecycle()
    val focused by AppSettings.equalizerFocused.collectAsStateWithLifecycle()
    val clarity by AppSettings.soundClarity.collectAsStateWithLifecycle()
    val bass by AppSettings.soundBass.collectAsStateWithLifecycle()
    val ambience by AppSettings.soundAmbience.collectAsStateWithLifecycle()
    val boost by AppSettings.soundBoost.collectAsStateWithLifecycle()
    val spatial by AppSettings.spatialAudio.collectAsStateWithLifecycle()
    val surroundLevel by AppSettings.surroundLevel.collectAsStateWithLifecycle()
    val surround = if (spatial) surroundLevel else 0

    val target = if (mode == EqualizerMode.DYNAMIC) toneCurve(toneX, toneY, focused) else manualCurve(bands)
    val gains = FloatArray(EqLayout.SLOTS) { slot ->
        val g by animateFloatAsState(
            target.gainsDb[slot],
            spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow),
            label = "sheetGain$slot",
        )
        g
    }
    val bassDb by animateFloatAsState(bass * 0.9f, spring(stiffness = Spring.StiffnessMediumLow), label = "sheetBass")
    val profile = if (mode == EqualizerMode.MANUAL) SoundProfile.matching(bands, clarity, bass, ambience, surround, boost) else null

    val glass = MaterialTheme.colorScheme.copy(
        background = Color.White,
        onBackground = Color.White,
        surface = Color.White.copy(alpha = 0.1f),
        onSurface = Color.White,
        onSurfaceVariant = Color.White.copy(alpha = 0.6f),
        outline = Color.White.copy(alpha = 0.22f),
    )

    PlayerDrawer(
        hazeState = hazeState,
        title = stringResource(R.string.sound),
        onDismiss = onDismiss,
        maxHeight = 640.dp,
    ) {
        MaterialTheme(colorScheme = glass) {
            Column(Modifier.fillMaxWidth()) {
                // Master switch.
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.06f))
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                            haptics.play(if (!enabled) Haptic.ToggleOn else Haptic.ToggleOff)
                            AppSettings.setEqualizerEnabled(!enabled)
                        }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.avyra_sound),
                            style = MaterialTheme.typography.bodyLarge,
                            color = Color.White.copy(alpha = 0.9f),
                        )
                        Text(
                            text = profile?.let { soundProfileLabel(it) }
                                ?: stringResource(if (mode == EqualizerMode.MANUAL) R.string.sound_profile_custom else R.string.equalizer_dynamic),
                            style = MaterialTheme.typography.labelMedium,
                            color = Color.White.copy(alpha = 0.55f),
                        )
                    }
                    IosSwitch(
                        checked = enabled,
                        onCheckedChange = {
                            haptics.play(if (it) Haptic.ToggleOn else Haptic.ToggleOff)
                            AppSettings.setEqualizerEnabled(it)
                        },
                    )
                }

                // Not dimmed with the switch: the spectrum is the music, on or off;
                // the curve greys itself out when the equaliser is off.
                Column {
                    SoundGraph(
                        gainsDb = gains,
                        qs = target.qs,
                        bassEffectDb = if (enabled) bassDb else 0f,
                        showHandles = false,
                        handleValues = bands,
                        enabled = enabled,
                        live = true,
                        onBandChange = { _, _ -> },
                    )
                }

                ProfileChips(
                    options = SoundProfile.entries,
                    selected = profile,
                    label = { soundProfileLabel(it) },
                    enabled = true,
                    edgePadding = 0.dp,
                ) { AppSettings.applySoundProfile(it) }

                Spacer(Modifier.height(10.dp))
                Column(
                    Modifier
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.06f)),
                ) {
                    EffectSlider(SfIcons.AutoAwesome, SettingsTint.Yellow, stringResource(R.string.effect_clarity),
                        stringResource(R.string.effect_clarity_subtitle), clarity, enabled, AppSettings::setSoundClarity)
                    EffectSlider(SfIcons.GraphicEq, SettingsTint.Pink, stringResource(R.string.effect_bass),
                        stringResource(R.string.effect_bass_subtitle), bass, enabled, AppSettings::setSoundBass)
                    EffectSlider(SfIcons.Waves, SettingsTint.Teal, stringResource(R.string.effect_ambience),
                        stringResource(R.string.effect_ambience_subtitle), ambience, enabled, AppSettings::setSoundAmbience)
                    EffectSlider(SfIcons.SurroundSound, SettingsTint.Indigo, stringResource(R.string.effect_surround),
                        stringResource(R.string.effect_surround_subtitle), surround, true, AppSettings::setSurround)
                    EffectSlider(SfIcons.VolumeUp, SettingsTint.Orange, stringResource(R.string.effect_boost),
                        stringResource(R.string.effect_boost_subtitle), boost, enabled, AppSettings::setSoundBoost)
                }

                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.06f))
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                            haptics.play(Haptic.Select)
                            onOpenEqualizer()
                        }
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Rounded.Tune, contentDescription = null, tint = Color.White.copy(alpha = 0.7f), modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(13.dp))
                    Text(
                        text = stringResource(R.string.sound_all_settings),
                        style = MaterialTheme.typography.bodyLarge,
                        color = Color.White.copy(alpha = 0.85f),
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                        contentDescription = null,
                        tint = Color.White.copy(alpha = 0.35f),
                    )
                }
            }
        }
    }
}
