package com.avyra.music

import androidx.media3.common.Player
import com.avyra.music.playback.MAX_QUEUE_HISTORY
import com.avyra.music.playback.LastPlayed
import com.avyra.music.playback.queueHistoryTrimCount
import com.avyra.music.playback.queueStartingAt
import com.avyra.music.playback.rotateExpiredHistory
import com.avyra.music.playback.skippedByQueueJump
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.Proxy

class QueueHistoryTest {

    @Test
    fun `history retains at most twenty five songs`() {
        assertEquals(0, queueHistoryTrimCount(MAX_QUEUE_HISTORY))
        assertEquals(1, queueHistoryTrimCount(MAX_QUEUE_HISTORY + 1))
        assertEquals(75, queueHistoryTrimCount(100))
    }

    @Test
    fun `a direct forward choice removes only bypassed songs`() {
        assertEquals(3..6, skippedByQueueJump(currentIndex = 2, targetIndex = 7))
    }

    @Test
    fun `next and previous navigation preserve the queue`() {
        assertNull(skippedByQueueJump(currentIndex = 2, targetIndex = 3))
        assertNull(skippedByQueueJump(currentIndex = 7, targetIndex = 2))
    }

    @Test
    fun `starting in the middle does not turn earlier unplayed rows into history`() {
        assertEquals(listOf("c", "d"), queueStartingAt(listOf("a", "b", "c", "d"), 2))
    }

    @Test
    fun `the saved queue is the whole queue for anything a listener builds`() {
        val window = LastPlayed.window(size = 300, index = 120)

        assertEquals(0 until 300, window)
    }

    @Test
    fun `a huge queue is still saved as a bounded window around the playing track`() {
        val window = LastPlayed.window(size = 10_000, index = 5_000)

        assertEquals(4_800, window.first)
        assertEquals(2_201, window.count())
    }

    @Test
    fun `the saved window keeps at most two hundred played rows`() {
        val window = LastPlayed.window(size = 10_000, index = 9_999)

        assertEquals(9_799, window.first)
        assertEquals(201, window.count())
    }

    @Test
    fun `rotating expired history is one queue edit and keeps the order`() {
        val queue = (0 until 754).toMutableList()
        var edits = 0
        val player = Proxy.newProxyInstance(
            Player::class.java.classLoader,
            arrayOf(Player::class.java),
        ) { _, method, args ->
            when (method.name) {
                "getMediaItemCount" -> queue.size
                "moveMediaItems" -> {
                    edits++
                    val moved = queue.subList(args[0] as Int, args[1] as Int).toList()
                    queue.removeAll(moved)
                    queue.addAll(args[2] as Int, moved)
                    null
                }
                "moveMediaItem" -> {
                    edits++
                    queue.add(args[1] as Int, queue.removeAt(args[0] as Int))
                    null
                }
                else -> null
            }
        } as Player

        player.rotateExpiredHistory(375)

        assertEquals(1, edits)
        assertEquals((375 until 754) + (0 until 375), queue)
    }

    @Test
    fun `nothing expired leaves the queue alone`() {
        val player = Proxy.newProxyInstance(
            Player::class.java.classLoader,
            arrayOf(Player::class.java),
        ) { _, method, _ ->
            if (method.name.startsWith("move")) throw AssertionError("moved nothing")
            if (method.name == "getMediaItemCount") 10 else null
        } as Player

        player.rotateExpiredHistory(0)
    }
}
