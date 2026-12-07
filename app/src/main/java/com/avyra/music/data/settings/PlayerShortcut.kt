package com.avyra.music.data.settings

/**
 * A button the player can show beside its ⋯, in the disc row next to the
 * title. Each one is an action the ⋯ menu already has, so the shortcut and the
 * menu row always do the same thing.
 *
 * Stored by [name], so renaming an entry drops it from anyone who picked it;
 * add new ones at the end and leave old names alone.
 */
enum class PlayerShortcut {
    FAVORITE,
    DOWNLOAD,
    ADD_TO_PLAYLIST,
    START_RADIO,
    SHARE,
    SLEEP_TIMER,
    ;

    companion object {
        /** The row fits the title plus three discs: two shortcuts and the ⋯. */
        const val MAX = 2

        /** What the player showed before this was a setting: the star alone. */
        val DEFAULT: List<PlayerShortcut> = listOf(FAVORITE)

        /**
         * Reads a stored list. Null (never set) is [DEFAULT]; an empty string
         * is a choice of no shortcuts. Unknown names and repeats are dropped,
         * and anything past [MAX] is cut, so a hand-edited or restored backup
         * can't overflow the row.
         */
        fun parse(stored: String?): List<PlayerShortcut> {
            if (stored == null) return DEFAULT
            return stored.split(",")
                .mapNotNull { name -> entries.firstOrNull { it.name == name.trim() } }
                .distinct()
                .take(MAX)
        }

        fun encode(shortcuts: List<PlayerShortcut>): String =
            shortcuts.distinct().take(MAX).joinToString(",") { it.name }

        /**
         * Tapping [shortcut] in the picker: off if it was on, otherwise added
         * at the end — so the order things are picked in is the order they sit
         * in, left to right. A full row is left alone rather than bumping the
         * first pick out from under the user.
         */
        fun toggle(current: List<PlayerShortcut>, shortcut: PlayerShortcut): List<PlayerShortcut> = when {
            shortcut in current -> current - shortcut
            current.size >= MAX -> current
            else -> current + shortcut
        }
    }
}
