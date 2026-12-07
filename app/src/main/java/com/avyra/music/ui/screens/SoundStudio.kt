package com.avyra.music.ui.screens

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.avyra.music.R
import androidx.compose.ui.res.stringResource
import com.avyra.music.playback.EqLayout
import com.avyra.music.playback.FilterKind
import com.avyra.music.playback.FilterSlot
import com.avyra.music.playback.audio.SpectrumTap
import com.avyra.music.playback.sectionGainDb
import com.avyra.music.ui.haptics.Haptic
import com.avyra.music.ui.haptics.rememberHaptics
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

// ---- Live spectrum ---------------------------------------------------------

/**
 * A 64-bar log-frequency spectrum of what is playing, updated every frame
 * while composed. Reads [SpectrumTap], which only copies audio while this is
 * listening. Everything is preallocated: a frame of this allocates nothing.
 */
private class SpectrumAnalyzer {
    val bars = FloatArray(BARS)
    private val window = FloatArray(FFT) { (0.5 - 0.5 * cos(2 * PI * it / (FFT - 1))).toFloat() }
    private val re = FloatArray(FFT)
    private val im = FloatArray(FFT)
    private val raw = FloatArray(FFT)
    private val target = FloatArray(BARS)

    fun update() {
        val stale = System.nanoTime() - SpectrumTap.lastWriteNanos > STALE_NANOS
        if (stale) {
            target.fill(0f)
        } else {
            SpectrumTap.snapshot(raw)
            for (i in 0 until FFT) {
                re[i] = raw[i] * window[i]
                im[i] = 0f
            }
            fft(re, im)
            val rate = SpectrumTap.sampleRate.toFloat()
            val binHz = rate / FFT
            for (b in 0 until BARS) {
                val lo = barHz(b)
                val hi = barHz(b + 1)
                val first = (lo / binHz).toInt().coerceIn(1, FFT / 2 - 1)
                val last = (hi / binHz).toInt().coerceIn(first, FFT / 2 - 1)
                var power = 0f
                for (k in first..last) power = maxOf(power, re[k] * re[k] + im[k] * im[k])
                // Amplitude of a full-scale sine through a Hann window is FFT/4.
                val amp = sqrt(power) / (FFT / 4f)
                val db = if (amp > 1e-7f) 20f * log10(amp) else -140f
                target[b] = ((db - FLOOR_DB) / -FLOOR_DB).coerceIn(0f, 1f)
            }
        }
        for (b in 0 until BARS) {
            val t = target[b]
            val c = bars[b]
            bars[b] = if (t > c) c + (t - c) * ATTACK else c + (t - c) * DECAY
        }
    }

    companion object {
        const val FFT = 2048
        const val BARS = 64
        private const val FLOOR_DB = -78f
        private const val ATTACK = 0.55f
        private const val DECAY = 0.12f
        private const val STALE_NANOS = 200_000_000L

        fun barHz(index: Int): Float = (GRAPH_MIN_HZ * (GRAPH_MAX_HZ / GRAPH_MIN_HZ).pow(index / BARS.toFloat()))

        /** In-place iterative radix-2 FFT. */
        private fun fft(re: FloatArray, im: FloatArray) {
            val n = re.size
            var j = 0
            for (i in 1 until n) {
                var bit = n shr 1
                while (j and bit != 0) {
                    j = j xor bit
                    bit = bit shr 1
                }
                j = j xor bit
                if (i < j) {
                    val tr = re[i]; re[i] = re[j]; re[j] = tr
                    val ti = im[i]; im[i] = im[j]; im[j] = ti
                }
            }
            var len = 2
            while (len <= n) {
                val angle = -2 * PI / len
                val wr = cos(angle).toFloat()
                val wi = sin(angle).toFloat()
                var i = 0
                while (i < n) {
                    var cr = 1f
                    var ci = 0f
                    for (k in 0 until len / 2) {
                        val a = i + k
                        val b = a + len / 2
                        val xr = re[b] * cr - im[b] * ci
                        val xi = re[b] * ci + im[b] * cr
                        re[b] = re[a] - xr
                        im[b] = im[a] - xi
                        re[a] += xr
                        im[a] += xi
                        val nr = cr * wr - ci * wi
                        ci = cr * wi + ci * wr
                        cr = nr
                    }
                    i += len
                }
                len = len shl 1
            }
        }
    }
}

// ---- The graph -------------------------------------------------------------

private const val GRAPH_MIN_HZ = 20f
private const val GRAPH_MAX_HZ = 20_000f
private const val GRAPH_RANGE_DB = 15f

private fun xFor(hz: Float, width: Float): Float =
    (ln(hz / GRAPH_MIN_HZ) / ln(GRAPH_MAX_HZ / GRAPH_MIN_HZ)) * width

private fun hzFor(x: Float, width: Float): Float =
    GRAPH_MIN_HZ * (GRAPH_MAX_HZ / GRAPH_MIN_HZ).pow((x / width).coerceIn(0f, 1f))

private val BASS_EFFECT_SLOT = FilterSlot(FilterKind.LOW_SHELF, 90f)

/** What the whole chain does at [hz]: every EQ section plus the Bass effect's shelf. */
private fun responseDb(gainsDb: FloatArray, qs: FloatArray, bassEffectDb: Float, hz: Float): Float {
    var db = 0f
    for (slot in 0 until EqLayout.SLOTS) db += sectionGainDb(EqLayout.slots[slot], gainsDb[slot], qs[slot], hz)
    return db + sectionGainDb(BASS_EFFECT_SLOT, bassEffectDb, 0.707f, hz)
}

/**
 * The equaliser as a picture: a live spectrum of what is playing, the curve
 * the filters actually produce (every section summed, plus the Bass effect's
 * shelf), and — in Manual — a handle on each band that can be dragged up and
 * down. Values arrive already animated from the caller, so a preset change
 * morphs the curve rather than jumping it.
 */
@Composable
internal fun SoundGraph(
    gainsDb: FloatArray,
    qs: FloatArray,
    bassEffectDb: Float,
    showHandles: Boolean,
    handleValues: List<Float>,
    enabled: Boolean,
    live: Boolean,
    onBandChange: (Int, Float) -> Unit,
) {
    val haptics = rememberHaptics()
    val primary = MaterialTheme.colorScheme.primary
    val grid = MaterialTheme.colorScheme.outline
    val label = MaterialTheme.colorScheme.onSurfaceVariant
    val knob = MaterialTheme.colorScheme.background
    val measurer = rememberTextMeasurer()
    val labelStyle = TextStyle(fontSize = 10.sp, color = label)

    val analyzer = remember { SpectrumAnalyzer() }
    var frame by remember { mutableLongStateOf(0L) }
    DisposableEffect(live) {
        SpectrumTap.listening = live
        onDispose { SpectrumTap.listening = false }
    }
    LaunchedEffect(live) {
        if (!live) return@LaunchedEffect
        var last = 0L
        while (true) {
            withFrameNanos { now ->
                if (now - last >= 30_000_000L) {
                    analyzer.update()
                    last = now
                    frame = now
                }
            }
        }
    }

    val latestValues by rememberUpdatedState(handleValues)
    val currentOnChange by rememberUpdatedState(onBandChange)
    var dragging by remember { mutableIntStateOf(-1) }

    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(GRAPH_HEIGHT)
            .padding(horizontal = 12.dp, vertical = 12.dp)
            .pointerInput(showHandles, enabled) {
                if (!showHandles || !enabled) return@pointerInput
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val w = size.width.toFloat()
                    // The band whose handle is nearest the finger, left to right.
                    val band = EqLayout.MANUAL_BANDS_HZ.indices.minByOrNull {
                        abs(xFor(EqLayout.MANUAL_BANDS_HZ[it], w) - down.position.x)
                    } ?: return@awaitEachGesture
                    down.consume()
                    dragging = band
                    haptics.play(Haptic.Select)
                    var last = latestValues.getOrElse(band) { 0f }
                    // Relative to where the finger landed: the handle is drawn on the
                    // summed curve, which is not the band's own value, so an absolute
                    // mapping would jump the band on first touch.
                    val startValue = last
                    val startY = down.position.y
                    fun report(y: Float) {
                        val h = size.height.toFloat()
                        val db = startValue + ((startY - y) / (h / 2)) * GRAPH_RANGE_DB
                        val range = EqLayout.MANUAL_RANGE_DB
                        val snapped = if (abs(db) < 0.6f) 0f else ((db * 2f).roundToInt() / 2f).coerceIn(-range, range)
                        if (abs(snapped - last) > 0.001f) {
                            if ((snapped * 2).roundToInt() % 2 == 0) haptics.play(Haptic.Tick)
                            last = snapped
                            currentOnChange(band, snapped)
                        }
                    }
                    while (true) {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        if (!change.pressed) {
                            change.consume()
                            break
                        }
                        if (change.positionChanged()) {
                            change.consume()
                            report(change.position.y)
                        }
                    }
                    dragging = -1
                }
            },
    ) {
        if (frame < 0L) return@Canvas // read so a new analyser frame redraws this
        val w = size.width
        val h = size.height
        val mid = h / 2

        // Grid: 0 dB strong, ±6 / ±12 faint, and the octave centres.
        for (db in intArrayOf(-12, -6, 6, 12)) {
            val y = mid - db / GRAPH_RANGE_DB * mid
            drawLine(grid.copy(alpha = 0.35f), Offset(0f, y), Offset(w, y), 0.5.dp.toPx())
        }
        drawLine(grid.copy(alpha = 0.8f), Offset(0f, mid), Offset(w, mid), 1.dp.toPx())
        for (hz in floatArrayOf(100f, 1_000f, 10_000f)) {
            val x = xFor(hz, w)
            drawLine(grid.copy(alpha = 0.3f), Offset(x, 0f), Offset(x, h), 0.5.dp.toPx())
        }

        // Spectrum: a filled skyline from the floor.
        if (live) {
            val bars = analyzer.bars
            val path = Path()
            path.moveTo(0f, h)
            for (b in 0 until SpectrumAnalyzer.BARS) {
                val x = xFor(SpectrumAnalyzer.barHz(b) * 1.05f, w)
                val y = h - bars[b] * h * 0.92f
                path.lineTo(x, y)
            }
            path.lineTo(w, h)
            path.close()
            drawPath(
                path,
                Brush.verticalGradient(
                    listOf(primary.copy(alpha = 0.34f), primary.copy(alpha = 0.03f)),
                ),
            )
        }

        // The response: every section summed, as the processor runs them.
        val curve = Path()
        val fill = Path()
        val steps = 140
        for (i in 0..steps) {
            val x = w * i / steps
            val hz = hzFor(x, w)
            val db = responseDb(gainsDb, qs, bassEffectDb, hz)
            val y = (mid - db.coerceIn(-GRAPH_RANGE_DB, GRAPH_RANGE_DB) / GRAPH_RANGE_DB * mid)
            if (i == 0) {
                curve.moveTo(x, y); fill.moveTo(x, mid); fill.lineTo(x, y)
            } else {
                curve.lineTo(x, y); fill.lineTo(x, y)
            }
        }
        fill.lineTo(w, mid)
        fill.close()
        val lineColor = if (enabled) primary else label
        drawPath(fill, lineColor.copy(alpha = 0.12f))
        drawPath(curve, lineColor, style = Stroke(width = 2.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))

        // Handles, in Manual.
        if (showHandles) {
            EqLayout.MANUAL_BANDS_HZ.forEachIndexed { i, hz ->
                val x = xFor(hz, w)
                // On the curve, where the band is actually heard.
                val db = responseDb(gainsDb, qs, bassEffectDb, hz).coerceIn(-GRAPH_RANGE_DB, GRAPH_RANGE_DB)
                val y = mid - db / GRAPH_RANGE_DB * mid
                val active = dragging == i
                val r = (if (active) 9.dp else 6.dp).toPx()
                drawCircle(Color.Black.copy(alpha = 0.2f), r + 1.5f, Offset(x, y + 1.5f))
                drawCircle(if (enabled) primary else label, r, Offset(x, y))
                drawCircle(knob, r * 0.45f, Offset(x, y))
            }
        }

        // Frequency labels along the floor.
        for (hz in floatArrayOf(31f, 125f, 500f, 2_000f, 8_000f)) {
            val text = if (hz < 1000f) hz.roundToInt().toString() else "${(hz / 1000f).roundToInt()}k"
            val layout = measurer.measure(text, labelStyle)
            val x = (xFor(hz, w) - layout.size.width / 2).coerceIn(0f, w - layout.size.width)
            drawText(layout, topLeft = Offset(x, h - layout.size.height.toFloat()))
        }
    }
}

private val GRAPH_HEIGHT = 230.dp

// ---- Profile chips ---------------------------------------------------------

/** A sideways row of pills; the selected one fills with the accent and springs. */
@Composable
internal fun <T> ProfileChips(
    options: List<T>,
    selected: T?,
    label: @Composable (T) -> String,
    enabled: Boolean,
    edgePadding: androidx.compose.ui.unit.Dp = GROUP_INSET,
    onSelect: (T) -> Unit,
) {
    val haptics = rememberHaptics()
    val listState = rememberLazyListState()
    // Bring the selected chip into view when it changes from outside (a reset).
    LaunchedEffect(selected) {
        val index = options.indexOf(selected)
        if (index >= 0) listState.animateScrollToItem(index.coerceAtLeast(0))
    }
    LazyRow(
        state = listState,
        contentPadding = PaddingValues(horizontal = edgePadding),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        items(options, key = { it.toString() }) { option ->
            val isSelected = option == selected
            val interaction = remember { MutableInteractionSource() }
            val pressed by interaction.collectIsPressedAsState()
            val scale by animateFloatAsState(
                if (pressed) 0.94f else 1f,
                spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium),
                label = "chipPress",
            )
            val fill by animateColorAsState(
                if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                tween(240),
                label = "chipFill",
            )
            val text by animateColorAsState(
                if (isSelected) Color.White else MaterialTheme.colorScheme.onSurface,
                tween(240),
                label = "chipText",
            )
            Box(
                modifier = Modifier
                    .graphicsLayer { scaleX = scale; scaleY = scale }
                    .clip(RoundedCornerShape(50))
                    .background(fill)
                    .clickable(
                        enabled = enabled,
                        interactionSource = interaction,
                        indication = null,
                    ) {
                        haptics.play(Haptic.Select)
                        onSelect(option)
                    }
                    .padding(horizontal = 16.dp, vertical = 9.dp),
            ) {
                Text(text = label(option), style = MaterialTheme.typography.bodyMedium, color = text, maxLines = 1)
            }
        }
    }
}

// ---- Effect sliders --------------------------------------------------------

/**
 * One effect: tile, name, what it does, its 0–10 amount, and a slider with a
 * detent at every step. The knob springs to the step under the finger, with a
 * tick each time it lands on a new one.
 */
@Composable
internal fun EffectSlider(
    icon: ImageVector,
    tint: Color,
    title: String,
    subtitle: String,
    value: Int,
    enabled: Boolean,
    onChange: (Int) -> Unit,
) {
    val haptics = rememberHaptics()
    val primary = MaterialTheme.colorScheme.primary
    val track = MaterialTheme.colorScheme.outline
    val knob = MaterialTheme.colorScheme.background
    val latest by rememberUpdatedState(value)
    val currentOnChange by rememberUpdatedState(onChange)
    val animated = remember { Animatable(value.toFloat()) }
    LaunchedEffect(value) {
        animated.animateTo(value.toFloat(), spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow))
    }
    val max = 10

    Column(Modifier.padding(horizontal = ROW_INSET, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            SettingsIconTile(tint) { Icon(icon, contentDescription = null, modifier = Modifier.size(ICON_SIZE)) }
            Spacer(Modifier.width(ICON_GAP))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onBackground)
                Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Spacer(Modifier.width(8.dp))
            Text(
                text = if (value == 0) stringResource(R.string.off) else value.toString(),
                style = MaterialTheme.typography.bodyLarge,
                color = if (value == 0) MaterialTheme.colorScheme.onSurfaceVariant else primary,
            )
        }
        Spacer(Modifier.height(10.dp))
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = TILE_SIZE + ICON_GAP)
                .height(28.dp)
                .pointerInput(enabled) {
                    if (!enabled) return@pointerInput
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        down.consume()
                        var last = latest
                        fun report(x: Float) {
                            val inset = 11.dp.toPx()
                            val usable = (size.width - inset * 2).coerceAtLeast(1f)
                            val step = (((x - inset) / usable) * max).roundToInt().coerceIn(0, max)
                            if (step != last) {
                                haptics.play(if (step == 0) Haptic.ToggleOff else Haptic.Tick)
                                last = step
                                currentOnChange(step)
                            }
                        }
                        report(down.position.x)
                        while (true) {
                            val event = awaitPointerEvent()
                            val change = event.changes.firstOrNull { it.id == down.id } ?: break
                            if (!change.pressed) {
                                change.consume()
                                break
                            }
                            if (change.positionChanged()) {
                                change.consume()
                                report(change.position.x)
                            }
                        }
                    }
                },
        ) {
            val inset = 11.dp.toPx()
            val usable = size.width - inset * 2
            val cy = size.height / 2
            val th = 5.dp.toPx()
            drawLine(track, Offset(inset, cy), Offset(inset + usable, cy), th, StrokeCap.Round)
            val x = inset + usable * (animated.value / max)
            if (animated.value > 0.02f) {
                drawLine(if (enabled) primary else track, Offset(inset, cy), Offset(x, cy), th, StrokeCap.Round)
            }
            for (s in 0..max) {
                val sx = inset + usable * s / max
                drawCircle(track.copy(alpha = 0.9f), 1.2.dp.toPx(), Offset(sx, cy))
            }
            drawCircle(Color.Black.copy(alpha = 0.18f), inset + 1.5f, Offset(x, cy + 1.5f))
            drawCircle(knob, inset, Offset(x, cy))
        }
    }
}

/** Small "LIVE" pill over the graph while the analyser is running. */
@Composable
internal fun LivePill(text: String) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.14f))
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
        Spacer(Modifier.width(5.dp))
        Text(text, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
    }
}
