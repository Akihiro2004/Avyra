package com.avyra.music.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer

/**
 * Motion for everything that opens over the app: alerts, form pages, the
 * account menu, Software Update.
 *
 * Those are drawn at the root behind a flag (`if (showX) …`), so clearing the
 * flag removed them in the same frame and nothing could animate out.
 * [AnimatedOverlay] keeps the content composed until its exit has played, and
 * hands the content its transition through [LocalOverlayScope]. Each surface
 * then picks its own motion with one of the modifiers below, so the call site
 * only says "this is an overlay" and the alert, the page or the menu decides
 * how it moves.
 */
val LocalOverlayScope = compositionLocalOf<AnimatedVisibilityScope?> { null }

/** UIKit's own curve: quick off the mark, a long settle. */
val IosEasing = CubicBezierEasing(0.32f, 0.72f, 0f, 1f)

/**
 * Shows [content] while [value] is non-null, and keeps showing the last value
 * while it animates out.
 */
@Composable
fun <T : Any> AnimatedOverlay(value: T?, content: @Composable (T) -> Unit) {
    val held = remember { arrayOfNulls<Any>(1) }
    if (value != null) held[0] = value
    AnimatedVisibility(
        visible = value != null,
        enter = EnterTransition.None,
        exit = ExitTransition.None,
    ) {
        @Suppress("UNCHECKED_CAST")
        val shown = (value ?: held[0]) as T? ?: return@AnimatedVisibility
        CompositionLocalProvider(LocalOverlayScope provides this) { content(shown) }
    }
}

@Composable
fun AnimatedOverlay(visible: Boolean, content: @Composable () -> Unit) =
    AnimatedOverlay(if (visible) Unit else null) { content() }

/**
 * Applies [enter]/[exit] when inside an [AnimatedOverlay]. Outside one there
 * is nothing to run an exit, so the surface still eases in through [fallback]
 * (handed 0 → 1) rather than appearing in a single frame.
 */
@Composable
private fun Modifier.overlayMotion(
    enter: EnterTransition,
    exit: ExitTransition,
    fallback: GraphicsLayerScope.(Float) -> Unit,
): Modifier {
    val scope = LocalOverlayScope.current
    val progress = remember { Animatable(if (scope != null) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (scope == null) progress.animateTo(1f, spring(dampingRatio = 0.86f, stiffness = 520f))
    }
    return if (scope != null) {
        with(scope) { this@overlayMotion.animateEnterExit(enter = enter, exit = exit) }
    } else {
        this.graphicsLayer { fallback(progress.value) }
    }
}

/** The dim behind an alert, a menu or a page. */
@Composable
fun Modifier.scrimMotion(): Modifier = overlayMotion(
    enter = fadeIn(tween(240)),
    exit = fadeOut(tween(200)),
) { alpha = it.coerceIn(0f, 1f) }

/** UIAlertController: grows in from slightly large, fades out in place. */
@Composable
fun Modifier.alertMotion(): Modifier = overlayMotion(
    enter = fadeIn(tween(180)) +
        scaleIn(spring(dampingRatio = 0.82f, stiffness = 480f), initialScale = 1.14f),
    exit = fadeOut(tween(170)) + scaleOut(tween(170), targetScale = 0.97f),
) {
    alpha = it.coerceIn(0f, 1f)
    val s = 1.14f - 0.14f * it
    scaleX = s
    scaleY = s
}

/** A menu dropping out of the control that opened it, at [origin]. */
@Composable
fun Modifier.menuMotion(origin: TransformOrigin): Modifier = overlayMotion(
    enter = fadeIn(tween(160)) +
        scaleIn(spring(dampingRatio = 0.78f, stiffness = 420f), initialScale = 0.6f, transformOrigin = origin),
    exit = fadeOut(tween(170)) + scaleOut(tween(200, easing = IosEasing), targetScale = 0.7f, transformOrigin = origin),
) {
    transformOrigin = origin
    alpha = it.coerceIn(0f, 1f)
    val s = 0.6f + 0.4f * it
    scaleX = s
    scaleY = s
}

/** A page pushed on from the trailing edge. */
@Composable
fun Modifier.pushMotion(): Modifier = overlayMotion(
    enter = slideInHorizontally(tween(440, easing = IosEasing)) { it },
    exit = slideOutHorizontally(tween(340, easing = IosEasing)) { it },
) { translationX = size.width * (1f - it) }

/** A full-screen sheet rising from the bottom. */
@Composable
fun Modifier.sheetMotion(): Modifier = overlayMotion(
    enter = slideInVertically(tween(480, easing = IosEasing)) { it },
    exit = slideOutVertically(tween(360, easing = IosEasing)) { it },
) { translationY = size.height * (1f - it) }

/** The spring a pressed control squeezes and releases on. */
val PressSpring = spring<Float>(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium)
