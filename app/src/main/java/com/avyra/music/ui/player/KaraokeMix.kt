package com.avyra.music.ui.player

/** Karaoke's four levels, 1 as recorded and 0 gone: the vocals out, the rest as recorded. */
data class KaraokeMix(
    val vocals: Float = 0f,
    val drums: Float = 1f,
    val bass: Float = 1f,
    val other: Float = 1f,
)
