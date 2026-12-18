package com.avyra.music.ui.player

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.avyra.music.R
import com.avyra.music.data.lyrics.LyricLine
import com.avyra.music.ui.haptics.Haptic
import com.avyra.music.ui.haptics.rememberHaptics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The lyrics view's buttons, one side at a time: romanization on the left, translation on the right. */
@Composable
internal fun LyricsToggles(
    translation: LyricsTranslationUi,
    lyrics: List<LyricLine>?,
    left: Boolean,
    enabled: Boolean = true,
) {
    val hasLyrics = enabled && !lyrics.isNullOrEmpty()
    if (left) {
        RomanizationToggleButton(
            state = translation.romanizationState,
            showingRomanization = translation.showingRomanization,
            enabled = hasLyrics,
            onClick = translation.toggleRomanization,
        )
    } else {
        TranslationToggleButton(
            state = translation.translationState,
            showingTranslation = translation.showingTranslation,
            enabled = hasLyrics,
            onClick = translation.toggleTranslation,
        )
    }
}

/** What the Karaoke segment and its caption show, worked out once from the settings. */
private enum class KaraokeLook { Off, Preparing, Singing, Problem }

@Composable
private fun karaokeLook(): KaraokeLook {
    val on by PlayerSettings.karaokeEnabled.collectAsStateWithLifecycle()
    val status by PlayerSettings.karaokeStatus.collectAsStateWithLifecycle()
    return when {
        !on -> KaraokeLook.Off
        status == KaraokeStatus.Singing -> KaraokeLook.Singing
        status == KaraokeStatus.NotOnThisOutput || status == KaraokeStatus.Failed -> KaraokeLook.Problem
        // Off is the flow's value for the moment before the service first answers.
        else -> KaraokeLook.Preparing
    }
}

/**
 * Bumped by a tap on a phone too slow for Karaoke, so the caption under the pill says why
 * nothing happened and the mic shakes its head.
 */
private var tooSlowTaps by mutableIntStateOf(0)

/**
 * Karaoke's segment in the output pill: one tap takes the vocals out, another brings them
 * back. It stays on from song to song until it is tapped off.
 *
 * Getting ready (the model, or this part of the song) is a ring running round the mic while
 * it breathes; the moment the vocals go, it pops and a ring ripples out of it. Something it
 * can't do (this output, a song it couldn't read, this phone) shakes it, and the caption
 * under the pill ([KaraokeCaption]) says what.
 */
@Composable
internal fun KaraokeSegment(width: androidx.compose.ui.unit.Dp, height: androidx.compose.ui.unit.Dp) {
    val look = karaokeLook()
    val unsupported by PlayerSettings.karaokeUnsupported.collectAsStateWithLifecycle()
    val chrome = LocalPlayerChrome.current
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()

    val scale = remember { Animatable(1f) }
    val shake = remember { Animatable(0f) }
    val ripple = remember { Animatable(1f) }
    val pop: suspend () -> Unit = {
        scale.snapTo(0.82f)
        scale.animateTo(1f, spring(dampingRatio = 0.38f, stiffness = Spring.StiffnessMediumLow))
    }
    val shakeHead: suspend () -> Unit = {
        shake.snapTo(0f)
        shake.animateTo(0f, keyframes {
            durationMillis = 420
            -7f at 60
            6f at 140
            -4f at 220
            2f at 300
        })
    }
    // Each change of state gets its own beat: the pop and ripple when the vocals go,
    // a shake when it can't.
    LaunchedEffect(look) {
        when (look) {
            KaraokeLook.Singing -> {
                haptics.play(Haptic.Tap)
                launch { pop() }
                ripple.snapTo(0f)
                ripple.animateTo(1f, tween(700))
            }
            KaraokeLook.Problem -> shakeHead()
            else -> Unit
        }
    }
    LaunchedEffect(tooSlowTaps) { if (tooSlowTaps > 0) shakeHead() }

    val lit = look != KaraokeLook.Off
    val fill by animateFloatAsState(if (lit) 0.14f else 0f, tween(260), label = "karaokeFill")
    val loading = look == KaraokeLook.Preparing
    val spin = rememberInfiniteTransition(label = "karaokeSpin")
    val angle by spin.animateFloat(
        0f, 360f, infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "karaokeAngle",
    )
    val sweep by spin.animateFloat(
        40f, 200f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "karaokeSweep",
    )
    val breath by spin.animateFloat(
        0.5f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "karaokeBreath",
    )
    val ringAlpha by animateFloatAsState(if (loading) 1f else 0f, tween(240), label = "karaokeRing")

    val tint = when {
        look == KaraokeLook.Problem || (unsupported && !lit) -> chromeWhite(0.42f)
        !lit && chrome -> brightRowInk()
        !lit -> chromeWhite(0.75f)
        chrome -> Color.White.copy(alpha = CHROME_FULL_ALPHA)
        else -> Color.White
    }
    val description = stringResource(if (lit) R.string.karaoke_stop else R.string.karaoke_start)
    val state = when (look) {
        KaraokeLook.Preparing -> stringResource(R.string.karaoke_preparing)
        KaraokeLook.Singing -> stringResource(R.string.karaoke_vocals_off)
        else -> null
    }
    Box(
        modifier = Modifier
            .width(width)
            .height(height)
            .background(Color.White.copy(alpha = fill))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.Switch,
            ) {
                haptics.play(Haptic.Tap)
                if (unsupported && !lit) {
                    tooSlowTaps++
                } else {
                    PlayerSettings.setKaraokeEnabled(!lit)
                    if (lit) scope.launch { pop() }
                }
            }
            .semantics {
                contentDescription = description
                if (state != null) stateDescription = state
            },
        contentAlignment = Alignment.Center,
    ) {
        val ringColor = Color.White
        Canvas(Modifier.size(34.dp)) {
            val stroke = 2.dp.toPx()
            val inset = stroke / 2
            if (ringAlpha > 0f) {
                drawArc(
                    color = ringColor.copy(alpha = 0.18f * ringAlpha),
                    startAngle = 0f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = Size(size.width - stroke, size.height - stroke),
                    style = Stroke(stroke),
                )
                drawArc(
                    color = ringColor.copy(alpha = 0.95f * ringAlpha),
                    startAngle = angle - 90f,
                    sweepAngle = sweep,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = Size(size.width - stroke, size.height - stroke),
                    style = Stroke(stroke, cap = StrokeCap.Round),
                )
            }
            // The ripple when the vocals go: a ring leaving the mic and fading as it grows.
            val r = ripple.value
            if (r < 1f) {
                drawCircle(
                    color = ringColor.copy(alpha = 0.55f * (1f - r)),
                    radius = size.minDimension / 2 * (0.6f + 0.9f * r),
                    style = Stroke(1.5.dp.toPx()),
                )
            }
        }
        Icon(
            imageVector = MicVocalIcon,
            contentDescription = null,
            tint = tint,
            modifier = Modifier
                .size(if (loading) 17.dp else 22.dp)
                .graphicsLayer {
                    scaleX = scale.value
                    scaleY = scale.value
                    translationX = shake.value.dp.toPx()
                    alpha = if (loading) breath else 1f
                },
        )
    }
}

/**
 * The line under the pill, while Karaoke has something to say: getting ready, the vocals
 * just gone, the vocals back, or why it can't. Otherwise [fallback], the output's own line.
 */
@Composable
internal fun KaraokeCaption(fallback: @Composable () -> Unit) {
    val look = karaokeLook()
    val status by PlayerSettings.karaokeStatus.collectAsStateWithLifecycle()
    // Said for a moment and then handed back to the output: the vocals going, coming back,
    // or a tap on a phone too slow for it.
    var flash by remember { mutableStateOf<Int?>(null) }
    var lastLook by remember { mutableStateOf(look) }
    LaunchedEffect(look) {
        val before = lastLook
        lastLook = look
        flash = when {
            look == KaraokeLook.Singing && before != KaraokeLook.Singing -> R.string.karaoke_vocals_off
            look == KaraokeLook.Off && before != KaraokeLook.Off -> R.string.karaoke_vocals_on
            else -> null
        }
        if (flash != null) {
            delay(CAPTION_FLASH_MS)
            flash = null
        }
    }
    LaunchedEffect(tooSlowTaps) {
        if (tooSlowTaps > 0) {
            flash = R.string.karaoke_setting_unsupported
            delay(CAPTION_FLASH_MS + 1_500)
            flash = null
        }
    }
    val line: Int? = flash ?: when (look) {
        KaraokeLook.Preparing -> R.string.karaoke_preparing
        KaraokeLook.Problem ->
            if (status == KaraokeStatus.Failed) R.string.karaoke_failed else R.string.karaoke_not_on_output
        else -> null
    }
    AnimatedContent(
        targetState = line,
        transitionSpec = {
            (fadeIn(tween(220)) + slideInVertically(tween(260)) { it / 2 }) togetherWith
                (fadeOut(tween(160)) + slideOutVertically(tween(200)) { -it / 2 })
        },
        contentAlignment = Alignment.Center,
        label = "karaokeCaption",
    ) { res ->
        if (res == null) {
            fallback()
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(0.8f),
                horizontalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (res == R.string.karaoke_preparing) {
                    LoadingDots()
                    Spacer(Modifier.width(6.dp))
                }
                Text(
                    text = stringResource(res),
                    // The output line's own size, on one line, so swapping them moves nothing.
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                    fontWeight = FontWeight.SemiBold,
                    color = chromeWhite(0.75f),
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Three dots rising in turn: the caption's "still working on it". */
@Composable
private fun LoadingDots() {
    val wave = rememberInfiniteTransition(label = "karaokeDots")
    val t by wave.animateFloat(0f, 1f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "karaokeDotsT")
    val color = chromeWhite(0.75f)
    Canvas(Modifier.size(width = 16.dp, height = 7.dp)) {
        val r = 1.6.dp.toPx()
        for (i in 0 until 3) {
            val phase = ((t - i * 0.18f) % 1f + 1f) % 1f
            val lift = if (phase < 0.5f) kotlin.math.sin(phase * 2 * Math.PI).toFloat() else 0f
            drawCircle(
                color = color.copy(alpha = color.alpha * (0.45f + 0.55f * lift)),
                radius = r,
                center = Offset(r + i * (size.width - 2 * r) / 2, size.height / 2 + r - lift * 2.5.dp.toPx()),
            )
        }
    }
}

private const val CAPTION_FLASH_MS = 2_200L

/** Lucide's mic-vocal, the desktop app's Karaoke button, drawn the same way: 2-wide round strokes. */
private val MicVocalIcon: ImageVector by lazy {
    val builder = ImageVector.Builder("MicVocal", 24.dp, 24.dp, 24f, 24f)
    listOf(
        "m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12",
        "M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2s-2.775-3.369-1.5-4.5",
        "M11 7a5 5 0 1 0 10 0a5 5 0 1 0 -10 0",
    ).forEach {
        builder.addPath(
            pathData = addPathNodes(it),
            stroke = SolidColor(Color.White),
            strokeLineWidth = 2f,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        )
    }
    builder.build()
}
