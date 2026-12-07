package com.avyra.music

import com.avyra.music.data.settings.AppSettings
import org.junit.Assert.assertEquals
import org.junit.Test

class LegacyEqualizerMigrationTest {

    private val sevenBandHz = listOf(60f, 150f, 400f, 1_000f, 2_500f, 6_000f, 14_000f)

    @Test
    fun `flat seven-band curve stays flat`() {
        assertEquals(List(10) { 0f }, AppSettings.resampleBands(List(7) { 0f }, sevenBandHz))
    }

    @Test
    fun `seven-band curve is sampled at the ten new centres`() {
        // Rising one step per old band.
        val tilt = listOf(0f, 1f, 2f, 3f, 4f, 5f, 6f)
        val migrated = AppSettings.resampleBands(tilt, sevenBandHz)
        assertEquals(10, migrated.size)
        // 1 kHz is a centre in both layouts, so it keeps its value exactly.
        assertEquals(3f, migrated[5], 0.01f)
        // Below the old bottom and above the old top, the end values hold.
        assertEquals(0f, migrated[0], 0.01f)
        assertEquals(6f, migrated[9], 0.01f)
        // Every step rises, as the tilt does.
        assertEquals(migrated.sorted(), migrated)
    }
}
