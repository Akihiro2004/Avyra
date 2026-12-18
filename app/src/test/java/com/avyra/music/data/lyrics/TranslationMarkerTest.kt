package com.avyra.music.data.lyrics

import kotlin.test.Test
import kotlin.test.assertEquals

class TranslationMarkerTest {
    @Test
    fun aChineseAnswerSplitsBackIntoItsLines() {
        // Google's zh-CN answer, as returned: each marker closes on U+E000.
        val body = "我会永远爱你\n0001\n今晚你别哭\n0002\n[合唱]"
        assertEquals(listOf("我会永远爱你", "今晚你别哭", "[合唱]"), LyricsTranslation.splitMarked(body))
    }

    @Test
    fun otherAnswersStillSplit() {
        val body = "Je t'aimerai toujours\n0001\nNe pleure pas ce soir"
        assertEquals(listOf("Je t'aimerai toujours", "Ne pleure pas ce soir"), LyricsTranslation.splitMarked(body))
    }

    @Test
    fun romanizedAnswersSplitOnTheMarkerDigitsGoogleLeaves() {
        // Google's dt=rm answers, as returned: the private-use characters are gone.
        assertEquals(
            listOf("Wǒ ài nǐ", "yuèliàng dàibiǎo wǒ de xīn", "2024 wǒmen"),
            LyricsTranslation.splitRomanized("Wǒ ài nǐ\n0001\nyuèliàng dàibiǎo wǒ de xīn\n0002\n2024 wǒmen", 3),
        )
        assertEquals(
            listOf("Kiminonaha", "yoru ni kakeru", "itoshi teru"),
            LyricsTranslation.splitRomanized("Kiminonaha  0001  yoru ni kakeru  0002  itoshi teru", 3),
        )
        assertEquals(listOf("salanghaeyo", "bogo sip-eo"), LyricsTranslation.splitRomanized("salanghaeyo\n0001\nbogo sip-eo", 2))
    }

    @Test
    fun romanizedMarkersStillSplitWhenKept() {
        assertEquals(listOf("a", "b"), LyricsTranslation.splitRomanized("a\n0001\nb", 2))
    }

    @Test
    fun aMissingRomanizedMarkerIsNotGuessed() {
        assertEquals(null, LyricsTranslation.splitRomanized("Wǒ ài nǐ yuèliàng", 2))
        assertEquals(listOf("only line"), LyricsTranslation.splitRomanized("only line", 1))
    }

    @Test
    fun loosePrivateUseCharactersAreDropped() {
        assertEquals(
            listOf("datte boku wa hoshidakara", "nante"),
            LyricsTranslation.splitRomanized("datte boku wa hoshidakara \uE000 0001 \uE001 nante", 2),
        )
    }
}
