package com.avyra.music.data.lyrics

import android.content.Context
import android.net.Uri
import com.avyra.music.data.DebugLog as Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream

/**
 * The lyrics already sitting inside a downloaded file.
 *
 * The read side of what the download path wrote — see `MediaTagger`, and the
 * three taggers under it. A track that was downloaded had its lyrics fetched
 * once, at download time, and written into the file; asking four servers for
 * them again every time it is played is a network round trip to arrive at a
 * string that is already on disk, and it is the reason a downloaded song showed
 * nothing at all with the connection off.
 *
 * Two fields are read, in this order:
 *
 *  - `AVYRA_LYRICS`, this app's own, holding the "enhanced" A2 form with the
 *    word timings intact — see [toEnhancedLrc].
 *  - the container's standard lyrics field, holding plain `[mm:ss.xx]` LRC.
 *
 * The second is what every other player reads and what older downloads have,
 * so it is the fallback rather than the exception. Preferring the first is what
 * keeps a downloaded song lighting up word by word instead of a line at a time.
 *
 * Never throws. A file that isn't one of the three containers, or is one and
 * has no lyrics in it, is a null — the caller falls back to the network, which
 * is exactly what it did before this existed.
 *
 * ### Offline packages
 *
 * One kind of download has no container to have been written into: an HLS or
 * DASH stream is saved as a directory of fMP4 segments behind a playlist, and
 * its `localUri` points at that playlist. `OfflineHls` and `OfflineDash` write
 * the lyrics beside it as a `lyrics.lrc` sidecar for exactly that reason — so
 * [sidecar] is tried first, and a package's lyrics come back the same shape as
 * a tagged file's. Without it those tracks fetched their lyrics from the
 * network on every play and showed none at all offline, which is the failure
 * this whole object exists to prevent.
 */
object EmbeddedLyrics {

    private const val TAG = "Avyra"
    private val WORD_LYRICS_FIELDS = listOf(WORD_LYRICS_FIELD, LEGACY_WORD_LYRICS_FIELD)

    /**
     * Most bytes worth pulling to find a tag.
     *
     * A cap rather than a size: this reads whatever region of the file holds
     * the metadata, and that region is small in all three containers — but its
     * length is stated *by the file*, so a corrupt or hostile one could claim
     * any number at all. `LyricsTag` caps what it writes at 64k, so anything
     * past this is not a tag this app produced.
     */
    private const val MAX_TAG_BYTES = 8 * 1024 * 1024

    /**
     * The lyrics inside [uriString], or null when it has none worth showing.
     *
     * Touches the filesystem, so it runs on [Dispatchers.IO] regardless of
     * where it is called from.
     */
    suspend fun forUri(context: Context, uriString: String): List<LyricLine>? =
        withContext(Dispatchers.IO) {
            val raw = runCatching { read(context, Uri.parse(uriString)) }
                .onFailure { Log.d(TAG, "no embedded lyrics in $uriString: ${it.message}") }
                .getOrNull()
                ?: return@withContext null
            // The same last pass the network sources get, so a downloaded track
            // and a streamed one draw their backing vocals the same way.
            linesOf(raw)?.withBackgroundVocals()
        }

    /**
     * [raw] as lines: LRC where it is stamped, else the words as plain,
     * unsynced lines — which is how most taggers store lyrics, and what an
     * MP3's `USLT` usually holds (#1020). Null when there is nothing to show.
     */
    internal fun linesOf(raw: String): List<LyricLine>? {
        val synced = LrcLib.parseLrc(raw).takeIf { lines -> lines.any { it.text.isNotBlank() } }
        // LRC's `[offset:+500]`: positive shows every line that much sooner.
        if (synced != null) return OFFSET_TAG.find(raw)?.groupValues?.get(1)?.toLongOrNull()
            ?.let { offset -> synced.map { it.shiftedBy(-offset) } } ?: synced
        // An LRC header with no stamped lines under it (`[ar:…]`, `[ti:…]`,
        // `[length:…]`) is metadata, not words to sing.
        return raw.lineSequence().map { it.trim() }
            .filter { it.isNotEmpty() && !LRC_ID_TAG.matches(it) }
            .map { LyricLine(0L, it) }.toList().ifEmpty { null }
    }

    internal fun LyricLine.shiftedBy(ms: Long): LyricLine {
        fun at(t: Long) = (t + ms).coerceAtLeast(0L)
        return copy(
            timeMs = at(timeMs),
            sungUntilMs = sungUntilMs?.let(::at),
            words = words.map { w ->
                w.copy(
                    startMs = at(w.startMs),
                    endMs = at(w.endMs),
                    syllables = w.syllables.map { it.copy(startMs = at(it.startMs), endMs = at(it.endMs)) },
                )
            },
            background = background?.shiftedBy(ms),
        )
    }

    /**
     * Whether [lines] carry timing. Only timed lyrics from the file end the
     * lookup; plain ones are a fallback a network source may still beat with
     * synced lines, as every MP3 got before its `USLT` was read.
     */
    fun isSynced(lines: List<LyricLine>): Boolean = lines.any { it.timeMs > 0L }

    /** The raw LRC text for the file, preferring this app's word-timed field. */
    private fun read(context: Context, uri: Uri): String? =
        sidecar(uri.path.takeIf { uri.scheme == "file" })
            ?: runCatching { lrcBeside(context, uri) }.getOrNull()
            ?: open(context, uri)?.use { fromBytes(it.readAtMost(MAX_TAG_BYTES)) }

    // ---- Sidecar beside a local song --------------------------------------------

    /**
     * `song.lrc` (or `.txt`) in the song's folder, as foobar2000, Poweramp and
     * every LRC download tool pair them. Read straight from disk where the
     * app may (Android 12 and older, or a file path), else through the music
     * folder the listener picked in Settings, whose grant covers every file in it.
     */
    private fun lrcBeside(context: Context, uri: Uri): String? {
        val path = (if (uri.scheme == "file") uri.path else mediaPath(context, uri)) ?: return null
        val audio = File(path)
        val base = audio.nameWithoutExtension
        val folder = audio.parentFile ?: return null
        folder.listFiles()?.let { items ->
            for (ext in SIDECAR_EXTENSIONS) {
                val found = items.firstOrNull { it.name.equals(base + ext, ignoreCase = true) } ?: continue
                if (found.length() in 1..MAX_TAG_BYTES.toLong()) return decodeText(found.readBytes()).takeIf { it.isNotBlank() }
            }
            // Android 13+ lists only media files to a media permission, so a miss here still tries the grant.
        }
        val tree = com.avyra.music.data.settings.AppSettings.localMusicFolderUri.value.takeIf { it.isNotBlank() } ?: return null
        val treeUri = Uri.parse(tree)
        val volume = android.provider.DocumentsContract.getTreeDocumentId(treeUri).substringBefore(':')
        val root = if (volume.equals("primary", ignoreCase = true)) "/storage/emulated/0/" else "/storage/$volume/"
        if (!path.startsWith(root)) return null
        val relative = path.removePrefix(root).substringBeforeLast('/')
        // ponytail: no folder listing through the grant, so only these spellings; listChildDocuments if people ask.
        for (name in SIDECAR_EXTENSIONS.flatMap { listOf(base + it, base + it.uppercase()) }) {
            val document = android.provider.DocumentsContract.buildDocumentUriUsingTree(treeUri, "$volume:$relative/$name")
            val bytes = runCatching { context.contentResolver.openInputStream(document)?.use { it.readAtMost(MAX_TAG_BYTES) } }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) return decodeText(bytes).takeIf { it.isNotBlank() }
        }
        return null
    }

    private fun mediaPath(context: Context, uri: Uri): String? =
        context.contentResolver.query(uri, arrayOf(android.provider.MediaStore.MediaColumns.DATA), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }

    /** A lyrics file's text: UTF-16 with a BOM, UTF-8, else Windows-1252 (an old LRC saved in a local code page). */
    internal fun decodeText(bytes: ByteArray): String {
        if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
        return runCatching {
            Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString().removePrefix("﻿")
        }.getOrElse { String(bytes, charset("windows-1252")) }
    }

    // ---- Imported -------------------------------------------------------------

    private fun importedFile(context: Context, videoId: String): File {
        val hash = java.security.MessageDigest.getInstance("SHA-1").digest(videoId.toByteArray())
            .joinToString("") { "%02x".format(it) }.take(24)
        return File(File(context.filesDir, "lyrics"), "$hash.lyrics")
    }

    /** Lyrics the listener imported for [videoId] (any song, streamed or local), parsed. */
    suspend fun imported(context: Context, videoId: String): List<LyricLine>? = withContext(Dispatchers.IO) {
        val file = importedFile(context, videoId)
        if (!file.isFile) return@withContext null
        runCatching { file.readText() }.getOrNull()?.let(::linesOf)?.withBackgroundVocals()
    }

    fun hasImported(context: Context, videoId: String): Boolean = importedFile(context, videoId).isFile

    /** Copies the picked file in as [videoId]'s lyrics. False when it is empty, too big or not text. */
    suspend fun import(context: Context, videoId: String, from: Uri): Boolean = withContext(Dispatchers.IO) {
        val bytes = runCatching { context.contentResolver.openInputStream(from)?.use { it.readAtMost(MAX_TAG_BYTES + 1) } }.getOrNull()
        if (bytes == null || bytes.isEmpty() || bytes.size > MAX_TAG_BYTES) return@withContext false
        val text = decodeText(bytes).trim()
        if (text.isEmpty() || linesOf(text) == null) return@withContext false
        val file = importedFile(context, videoId)
        file.parentFile?.mkdirs()
        file.writeText(text)
        true
    }

    fun removeImported(context: Context, videoId: String): Boolean = importedFile(context, videoId).delete()

    /**
     * The `lyrics.lrc` written next to the offline package playlist at [path].
     *
     * Recognised by the playlist rather than by the directory it sits in: the
     * package lives under a path this module has no business knowing, and a
     * local `.m3u8` is only ever one of these packages — nothing else in the
     * app saves a playlist to disk. What the sidecar holds is the enhanced A2
     * form where the download found one, which is why it is preferred over a
     * container search rather than used as a fallback to it.
     *
     * Takes the path rather than the `Uri` it came out of so the pairing with
     * the writers can be tested on a real directory, without a device.
     */
    internal fun sidecar(path: String?): String? {
        val playlist = path?.let(::File)?.takeIf { it.name.endsWith(".m3u8", ignoreCase = true) }
            ?: return null
        val file = File(playlist.parentFile ?: return null, "lyrics.lrc")
        // Bounded for the same reason [MAX_TAG_BYTES] is: this is read into a
        // string, and the size on disk is the only thing that says how big one.
        if (!file.isFile || file.length() !in 1..MAX_TAG_BYTES.toLong()) return null
        return runCatching { file.readText() }
            .onFailure { Log.d(TAG, "could not read $file: ${it.message}") }
            .getOrNull()
            ?.takeIf { it.isNotBlank() }
    }

    /**
     * The raw LRC text in [head], whichever of the three containers it is.
     *
     * Split from [read] so the parsing can be tested against bytes a tagger
     * just produced, without a device or a `Context` in the way — the round
     * trip is the only thing that proves a reader and a writer agree.
     */
    internal fun fromBytes(head: ByteArray): String? {
        val found = when {
            head.startsWith(FLAC_MAGIC) -> flac(head)
            head.startsWith(MATROSKA_MAGIC) -> matroska(head)
            head.isMp4() -> mp4(head)
            head.startsWith(ID3_MAGIC) -> id3(head)
            head.startsWith(OGG_MAGIC) -> ogg(head)
            else -> null
        }
        return found?.takeIf { it.isNotBlank() }
    }

    private fun open(context: Context, uri: Uri): InputStream? =
        if (uri.scheme == "file") {
            uri.path?.let { File(it).takeIf(File::exists)?.inputStream() }
        } else {
            context.contentResolver.openInputStream(uri)
        }

    // ---- MP4 / M4A ----------------------------------------------------------

    /**
     * The `©lyr` atom's text, or this app's freeform one where it is present.
     *
     * Both live under `moov/udta/meta/ilst`, and the search is scoped to `moov`
     * rather than run over the file: a four-byte pattern turns up in audio data
     * often enough that scanning the whole thing would eventually read a frame
     * as a tag. Inside `moov` the same pattern is a tag or it is nothing.
     */
    private fun mp4(bytes: ByteArray): String? {
        val moov = topLevelBox(bytes, "moov") ?: return null
        // Exclusive, and deliberately so: the lyrics are the last item written
        // into `ilst`, so their value ends exactly on `moov`'s own end — an
        // inclusive bound here rejects the one atom this is looking for.
        val end = moov.last + 1
        return ilstText(bytes, moov.first, end, freeform = true)
            ?: ilstText(bytes, moov.first, end, freeform = true, legacy = true)
            ?: ilstText(bytes, moov.first, end, freeform = false)
    }

    /**
     * The bounds of a top-level box, without walking into it.
     *
     * `moov` is not required to come before the audio — a file written without
     * the faststart pass puts it after `mdat` — so this steps box to box rather
     * than assuming a position.
     */
    private fun topLevelBox(bytes: ByteArray, type: String): IntRange? {
        var pos = 0
        while (pos + 8 <= bytes.size) {
            val declared = readU32(bytes, pos)
            var headerLen = 8
            var size = declared
            if (declared == 1L) {
                if (pos + 16 > bytes.size) return null
                size = readU64(bytes, pos + 8)
                headerLen = 16
            } else if (declared == 0L) {
                size = (bytes.size - pos).toLong()
            }
            if (size < headerLen || size > Int.MAX_VALUE) return null
            val end = (pos + size).toInt().coerceAtMost(bytes.size)
            if (String(bytes, pos + 4, 4, Charsets.ISO_8859_1) == type) return pos until end
            pos += size.toInt()
        }
        return null
    }

    /**
     * The text of the lyrics item inside [within].
     *
     * [freeform] picks which of the two: this app's `----` item, whose name is
     * carried in a `name` box beside the value, or the standard `©lyr`, whose
     * four-byte type *is* the name. They are stored differently enough that one
     * search cannot find both.
     */
    private fun ilstText(
        bytes: ByteArray,
        from: Int,
        endExclusive: Int,
        freeform: Boolean,
        legacy: Boolean = false,
    ): String? {
        val marker = when {
            !freeform -> LYR_ATOM
            legacy -> LEGACY_WORD_LYRICS_FIELD.toByteArray(Charsets.UTF_8)
            else -> WORD_LYRICS_FIELD.toByteArray(Charsets.UTF_8)
        }
        var at = from
        while (true) {
            val found = bytes.indexOf(marker, at, endExclusive) ?: return null
            // The value is the first `data` box after the name, in both layouts:
            // a freeform item is mean/name/data, a standard one is type/data.
            val data = bytes.indexOf(DATA_ATOM, found, endExclusive) ?: return null
            dataText(bytes, data, endExclusive)?.let { return it }
            at = found + marker.size
        }
    }

    /**
     * An iTunes `data` box's payload as text.
     *
     * The box is version/flags(4) + locale(4) + the value, and the length in
     * front of it is what says where the value stops — a lyric sheet has
     * newlines in it and nothing else terminates it.
     */
    private fun dataText(bytes: ByteArray, dataAt: Int, endExclusive: Int): String? {
        val start = dataAt - 4
        if (start < 0 || dataAt + 12 > endExclusive) return null
        val size = readU32(bytes, start).toInt()
        if (size <= 16 || start + size > endExclusive) return null
        // Type indicator 1 is UTF-8 text; a cover's 13/14 is the other thing a
        // `data` box holds, and decoding a JPEG as a string is not a lyric.
        if (readU32(bytes, dataAt + 4).toInt() != 1) return null
        return String(bytes, dataAt + 12, start + size - (dataAt + 12), Charsets.UTF_8)
    }

    // ---- FLAC ---------------------------------------------------------------

    /**
     * The `LYRICS` (or [WORD_LYRICS_FIELD]) comment out of the `VORBIS_COMMENT` block.
     *
     * Every length in the block is **little-endian** — it reuses Ogg Vorbis'
     * layout, which is the one part of FLAC that isn't big-endian.
     */
    private fun flac(bytes: ByteArray): String? {
        var pos = FLAC_MAGIC.size
        while (pos + 4 <= bytes.size) {
            val flags = bytes[pos].toInt() and 0xFF
            val length = ((bytes[pos + 1].toInt() and 0xFF) shl 16) or
                ((bytes[pos + 2].toInt() and 0xFF) shl 8) or
                (bytes[pos + 3].toInt() and 0xFF)
            val start = pos + 4
            if (start + length > bytes.size) return null
            if (flags and 0x7F == FLAC_VORBIS_COMMENT) {
                return vorbisComment(bytes, start, start + length)
            }
            if (flags and 0x80 != 0) return null
            pos = start + length
        }
        return null
    }

    private fun vorbisComment(bytes: ByteArray, start: Int, end: Int): String? {
        var pos = start
        fun u32(): Int? {
            if (pos + 4 > end) return null
            val v = (bytes[pos].toInt() and 0xFF) or ((bytes[pos + 1].toInt() and 0xFF) shl 8) or
                ((bytes[pos + 2].toInt() and 0xFF) shl 16) or ((bytes[pos + 3].toInt() and 0xFF) shl 24)
            pos += 4
            return v
        }
        val vendor = u32() ?: return null
        pos += vendor
        val count = u32() ?: return null
        var timed: String? = null
        var plain: String? = null
        repeat(count.coerceAtMost(4_096)) {
            val length = u32() ?: return timed ?: plain
            if (length < 0 || pos + length > end) return timed ?: plain
            val entry = String(bytes, pos, length, Charsets.UTF_8)
            pos += length
            val name = entry.substringBefore('=').uppercase()
            val value = entry.substringAfter('=', "")
            // This app's own field wins outright; the standard ones are held in
            // case it turns out to be the only one there.
            if (name in WORD_LYRICS_FIELDS && value.isNotBlank()) return value
            // LYRICS, or Mp3tag's UNSYNCEDLYRICS / SYNCEDLYRICS: timed text before plain.
            if (LYRICS_DESCRIPTION.matches(name) && value.isNotBlank()) {
                if (TIMED.containsMatchIn(value)) { if (timed == null) timed = value } else if (plain == null) plain = value
            }
        }
        return timed ?: plain
    }

    // ---- Ogg Vorbis / Opus --------------------------------------------------

    /**
     * The comment header of an Ogg Vorbis or Opus file, read as FLAC's is.
     * It is the second packet and often spans pages (a cover makes it big), so
     * the first pages' payloads are joined back together before it is looked for.
     */
    private fun ogg(bytes: ByteArray): String? {
        val packets = ByteArrayOutputStream()
        var pos = 0
        while (pos + 27 <= bytes.size && bytes.copyOfRange(pos, pos + 4).contentEquals(OGG_MAGIC)) {
            val segments = bytes[pos + 26].toInt() and 0xFF
            val dataAt = pos + 27 + segments
            if (dataAt > bytes.size) break
            var length = 0
            for (i in 0 until segments) length += bytes[pos + 27 + i].toInt() and 0xFF
            if (dataAt + length > bytes.size) break
            packets.write(bytes, dataAt, length)
            pos = dataAt + length
        }
        val joined = packets.toByteArray()
        OGG_COMMENT_MARKERS.forEach { marker ->
            val at = joined.indexOf(marker, 0, joined.size) ?: return@forEach
            return vorbisComment(joined, at + marker.size, joined.size)
        }
        return null
    }

    // ---- Matroska / WebM ----------------------------------------------------

    /**
     * The `LYRICS` SimpleTag's string.
     *
     * Scanned for rather than walked down to: the tags a download writes are
     * appended after everything else (see `WebmTagger`), so reaching them
     * properly would mean parsing the whole Segment — every cluster of audio —
     * to arrive at the last few hundred bytes. The name is matched inside a
     * `TagName` element and the value read out of the `TagString` that follows,
     * so this is looking at tag structure rather than guessing at loose bytes.
     */
    private fun matroska(bytes: ByteArray): String? {
        var plain: String? = null
        for (name in WORD_LYRICS_FIELDS + "LYRICS") {
            val needle = name.toByteArray(Charsets.US_ASCII)
            var from = 0
            while (true) {
                val at = bytes.indexOf(needle, from, bytes.size) ?: break
                from = at + needle.size
                // The name element's own header sits immediately in front of it:
                // id(2) + a one-byte length for a name this short.
                if (at < 3 || bytes[at - 3] != ID_TAGNAME[0] || bytes[at - 2] != ID_TAGNAME[1]) continue
                if ((bytes[at - 1].toInt() and 0x7F) != needle.size) continue
                val string = bytes.indexOf(ID_TAGSTRING, from, bytes.size) ?: continue
                val size = readVint(bytes, string + 2) ?: continue
                val valueAt = string + 2 + size.width
                if (size.value <= 0 || valueAt + size.value > bytes.size) continue
                val value = String(bytes, valueAt, size.value.toInt(), Charsets.UTF_8)
                if (value.isBlank()) continue
                if (name in WORD_LYRICS_FIELDS) return value
                if (plain == null) plain = value
            }
        }
        return plain
    }

    private class Vint(val value: Long, val width: Int)

    /**
     * An EBML variable-length integer: the highest set bit of the first byte
     * gives the width, and the bits after it are the value.
     */
    private fun readVint(bytes: ByteArray, offset: Int): Vint? {
        if (offset >= bytes.size) return null
        val first = bytes[offset].toInt() and 0xFF
        if (first == 0) return null
        var width = 1
        var mask = 0x80
        while (first and mask == 0) {
            mask = mask shr 1
            width++
        }
        if (offset + width > bytes.size) return null
        var value = (first and mask.inv() and 0xFF).toLong()
        for (i in 1 until width) value = (value shl 8) or (bytes[offset + i].toLong() and 0xFF)
        return Vint(value, width)
    }

    // ---- Bytes --------------------------------------------------------------

    /** Reads up to [max] bytes, which is all of a normal file and a prefix of a huge one. */
    private fun InputStream.readAtMost(max: Int): ByteArray {
        val out = ByteArrayOutputStream(minOf(max, 1 shl 16))
        val buffer = ByteArray(1 shl 16)
        var total = 0
        while (total < max) {
            val read = read(buffer, 0, minOf(buffer.size, max - total))
            if (read <= 0) break
            out.write(buffer, 0, read)
            total += read
        }
        return out.toByteArray()
    }

    // ---- MP3 (ID3v2) ---------------------------------------------------------

    /**
     * The lyrics in an MP3's ID3v2 tag, from whichever frame holds them:
     *
     *  - `TXXX:LYRICS` (and `UNSYNCEDLYRICS` / `SYNCEDLYRICS`): what foobar2000
     *    shows as `<LYRICS>` and Mp3tag writes, often LRC with its stamps;
     *  - `SYLT`, the standard synced frame, stamped in milliseconds;
     *  - `USLT` (`ULT` in v2.2), the plain lyrics field every tagger writes (#1020).
     *
     * Taggers leave several copies side by side, so the first *timed* text
     * wins, then SYLT, then the first plain text.
     *
     * ponytail: v2.4's per-frame unsynchronisation and compression flags are
     * not undone; such a frame reads as no lyrics, as every MP3 did before.
     */
    private fun id3(head: ByteArray): String? {
        if (head.size < 10) return null
        val major = head[3].toInt()
        if (major !in 2..4) return null
        val flags = head[5].toInt()
        val tagEnd = minOf(head.size, 10 + syncsafe(head, 6))
        // v2.2 and v2.3 may unsynchronise the whole tag: FF 00 stands for FF.
        val bytes = if (flags and 0x80 != 0 && major < 4) deUnsync(head, 10, tagEnd) else head.copyOfRange(10, tagEnd)
        var at = 0
        if (flags and 0x40 != 0 && major >= 3 && bytes.size >= 4) {
            at += if (major == 4) syncsafe(bytes, 0) else readU32(bytes, 0).toInt() + 4
        }
        val idLength = if (major == 2) 3 else 4
        val headerLength = if (major == 2) 6 else 10
        var plain: String? = null
        var synced: String? = null
        while (at in 0..bytes.size - headerLength) {
            if (bytes[at] == 0.toByte()) break // padding
            val id = String(bytes, at, idLength, Charsets.ISO_8859_1)
            val size = when (major) {
                2 -> ((bytes[at + 3].toInt() and 0xFF) shl 16) or ((bytes[at + 4].toInt() and 0xFF) shl 8) or
                    (bytes[at + 5].toInt() and 0xFF)
                4 -> syncsafe(bytes, at + 4)
                else -> readU32(bytes, at + 4).toInt()
            }
            val body = at + headerLength
            if (size <= 0 || body + size > bytes.size) break
            val text = when (id) {
                "USLT", "ULT" -> usltText(bytes, body, body + size)
                "TXXX", "TXX" -> txxxLyrics(bytes, body, body + size)
                "SYLT", "SLT" -> { if (synced == null) synced = syltText(bytes, body, body + size); null }
                else -> null
            }
            if (text != null) {
                if (TIMED.containsMatchIn(text)) return text
                if (plain == null) plain = text
            }
            at = body + size
        }
        return synced ?: plain
    }

    private fun charsetOf(encoding: Byte): java.nio.charset.Charset? = when (encoding.toInt()) {
        0 -> Charsets.ISO_8859_1
        1 -> Charsets.UTF_16
        2 -> Charsets.UTF_16BE
        3 -> Charsets.UTF_8
        else -> null
    }

    /** Where the text terminated at or after [from] ends, past its terminator; [until] when it never does. */
    private fun pastTerminator(bytes: ByteArray, from: Int, until: Int, wide: Boolean): Int {
        var at = from
        while (at < until) {
            if (!wide && bytes[at] == 0.toByte()) return at + 1
            if (wide && at + 1 < until && bytes[at] == 0.toByte() && bytes[at + 1] == 0.toByte()) return at + 2
            at += if (wide) 2 else 1
        }
        return until
    }

    /** encoding, three-letter language, a terminated description, then the lyrics. */
    private fun usltText(bytes: ByteArray, from: Int, until: Int): String? {
        if (until - from < 5) return null
        val charset = charsetOf(bytes[from]) ?: return null
        val at = pastTerminator(bytes, from + 4, until, charset != Charsets.ISO_8859_1 && charset != Charsets.UTF_8)
        if (at >= until) return null
        return String(bytes, at, until - at, charset).trimEnd('\u0000').takeIf { it.isNotBlank() }
    }

    /** A `TXXX` frame's value when its description names lyrics: encoding, description, value. */
    private fun txxxLyrics(bytes: ByteArray, from: Int, until: Int): String? {
        if (until - from < 2) return null
        val charset = charsetOf(bytes[from]) ?: return null
        val wide = charset != Charsets.ISO_8859_1 && charset != Charsets.UTF_8
        val valueAt = pastTerminator(bytes, from + 1, until, wide)
        val name = String(bytes, from + 1, valueAt - from - 1, charset).trimEnd('\u0000').trim()
        if (!LYRICS_DESCRIPTION.matches(name) || valueAt >= until) return null
        return String(bytes, valueAt, until - valueAt, charset).trimEnd('\u0000').takeIf { it.isNotBlank() }
    }

    /**
     * A `SYLT` frame as LRC: encoding, language, stamp format, content type, a
     * terminated description, then (terminated text, 4-byte stamp) pairs.
     * Only millisecond stamps (format 2); MPEG-frame stamps need the bitrate.
     */
    internal fun syltText(bytes: ByteArray, from: Int, until: Int): String? {
        if (until - from < 7 || bytes[from + 4].toInt() != 2) return null
        val charset = charsetOf(bytes[from]) ?: return null
        val wide = charset != Charsets.ISO_8859_1 && charset != Charsets.UTF_8
        var at = pastTerminator(bytes, from + 6, until, wide)
        val out = StringBuilder()
        while (at < until) {
            val textEnd = pastTerminator(bytes, at, until, wide)
            if (textEnd + 4 > until) break
            val text = String(bytes, at, textEnd - at, charset).trimEnd('\u0000').replace(Regex("[\r\n]+"), " ").trim()
            val ms = readU32(bytes, textEnd)
            if (text.isNotEmpty()) out.append(lrcStamp(ms)).append(text).append('\n')
            at = textEnd + 4
        }
        return out.toString().takeIf { it.isNotBlank() }
    }

    private fun lrcStamp(ms: Long): String {
        val cs = ms / 10
        return "[%02d:%02d.%02d]".format(cs / 6000, cs / 100 % 60, cs % 100)
    }

    private fun syncsafe(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0x7F) shl 21) or ((b[off + 1].toInt() and 0x7F) shl 14) or
            ((b[off + 2].toInt() and 0x7F) shl 7) or (b[off + 3].toInt() and 0x7F)

    private fun deUnsync(b: ByteArray, from: Int, until: Int): ByteArray {
        val out = ByteArrayOutputStream(until - from)
        var i = from
        while (i < until) {
            out.write(b[i].toInt())
            i += if (b[i] == 0xFF.toByte() && i + 1 < until && b[i + 1] == 0.toByte()) 2 else 1
        }
        return out.toByteArray()
    }

    private fun ByteArray.startsWith(prefix: ByteArray): Boolean {
        if (size < prefix.size) return false
        return prefix.indices.all { this[it] == prefix[it] }
    }

    /** `ftyp` at offset 4 is what says "this is an MP4" — there is no leading magic. */
    private fun ByteArray.isMp4(): Boolean =
        size > 12 && this[4] == 'f'.code.toByte() && this[5] == 't'.code.toByte() &&
            this[6] == 'y'.code.toByte() && this[7] == 'p'.code.toByte()

    private fun ByteArray.indexOf(needle: ByteArray, from: Int, until: Int): Int? {
        if (needle.isEmpty()) return null
        val last = minOf(until, size) - needle.size
        var i = from.coerceAtLeast(0)
        outer@ while (i <= last) {
            for (j in needle.indices) {
                if (this[i + j] != needle[j]) {
                    i++
                    continue@outer
                }
            }
            return i
        }
        return null
    }

    private fun readU32(b: ByteArray, off: Int): Long =
        ((b[off].toLong() and 0xFF) shl 24) or ((b[off + 1].toLong() and 0xFF) shl 16) or
            ((b[off + 2].toLong() and 0xFF) shl 8) or (b[off + 3].toLong() and 0xFF)

    private fun readU64(b: ByteArray, off: Int): Long {
        var v = 0L
        for (i in 0 until 8) v = (v shl 8) or (b[off + i].toLong() and 0xFF)
        return v
    }

    private const val FLAC_VORBIS_COMMENT = 4
    private val FLAC_MAGIC = "fLaC".toByteArray(Charsets.US_ASCII)
    private val ID3_MAGIC = "ID3".toByteArray(Charsets.US_ASCII)
    private val SIDECAR_EXTENSIONS = listOf(".lrc", ".txt")
    private val OGG_MAGIC ="OggS".toByteArray(Charsets.US_ASCII)
    private val OGG_COMMENT_MARKERS = listOf(
        "OpusTags".toByteArray(Charsets.US_ASCII),
        byteArrayOf(3) + "vorbis".toByteArray(Charsets.US_ASCII),
    )
    private val LRC_ID_TAG = Regex("""\[[A-Za-z#]+:[^\]]*]""")
    private val OFFSET_TAG = Regex("""(?im)^\s*\[offset:\s*([+-]?\d+)\s*]""")
    private val TIMED = Regex("""\[\d{1,2}:\d{2}[.:]\d{2,3}]""")
    /** foobar2000's LYRICS, Mp3tag's UNSYNCEDLYRICS / SYNCEDLYRICS, and ffmpeg's USLT. */
    private val LYRICS_DESCRIPTION = Regex("""(?i)(?:un)?(?:synced)?lyrics(?:-\w+)?|uslt""")
    private val MATROSKA_MAGIC = byteArrayOf(0x1A, 0x45, 0xDF.toByte(), 0xA3.toByte())
    private val DATA_ATOM = "data".toByteArray(Charsets.ISO_8859_1)
    private val LYR_ATOM = byteArrayOf(0xA9.toByte()) + "lyr".toByteArray(Charsets.ISO_8859_1)
    private val ID_TAGNAME = byteArrayOf(0x45, 0xA3.toByte())
    private val ID_TAGSTRING = byteArrayOf(0x44, 0x87.toByte())
}
