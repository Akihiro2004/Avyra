package com.avyra.music.data.settings

import com.avyra.music.data.settings.PlayerShortcut.DOWNLOAD
import com.avyra.music.data.settings.PlayerShortcut.FAVORITE
import com.avyra.music.data.settings.PlayerShortcut.SHARE
import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerShortcutTest {

    @Test
    fun neverSetKeepsTheStar() {
        assertEquals(listOf(FAVORITE), PlayerShortcut.parse(null))
    }

    @Test
    fun emptyIsAChoiceOfNone() {
        assertEquals(emptyList<PlayerShortcut>(), PlayerShortcut.parse(""))
    }

    @Test
    fun parseDropsUnknownRepeatsAndOverflow() {
        assertEquals(
            listOf(SHARE, DOWNLOAD),
            PlayerShortcut.parse("SHARE,GONE,SHARE,DOWNLOAD,FAVORITE"),
        )
    }

    @Test
    fun roundTripsInOrder() {
        val picked = listOf(DOWNLOAD, FAVORITE)
        assertEquals(picked, PlayerShortcut.parse(PlayerShortcut.encode(picked)))
    }

    @Test
    fun toggleAddsAtTheEndRemovesAndStopsWhenFull() {
        val one = PlayerShortcut.toggle(emptyList(), SHARE)
        val two = PlayerShortcut.toggle(one, FAVORITE)
        assertEquals(listOf(SHARE, FAVORITE), two)
        assertEquals(two, PlayerShortcut.toggle(two, DOWNLOAD))
        assertEquals(listOf(FAVORITE), PlayerShortcut.toggle(two, SHARE))
    }
}
