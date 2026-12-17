package com.avyra.music

import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.avyra.music.data.Http
import com.avyra.music.playback.karaoke.StemSeparator
import com.avyra.music.playback.smart.AutomixModels
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.security.MessageDigest

/**
 * Karaoke's stem model runs on the ONNX Runtime the app ships
 * (app/libs/onnxruntime-android-*-automix.aar, a build with only the operators
 * the models need). A runtime built before the model was added loads Automix
 * fine and fails here, and every song then reads "Karaoke couldn't read this song".
 *
 *     adb shell am instrument -w -e class com.avyra.music.StemModelLoadsTest \
 *         com.avyra.music.dev.test/androidx.test.runner.AndroidJUnitRunner
 */
@RunWith(AndroidJUnit4::class)
class StemModelLoadsTest {
    @Test
    fun stemModelSeparatesASegment() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val model = File(context.cacheDir, AutomixModels.STEMS.fileName)
        if (model.length() != AutomixModels.STEMS.bytes) {
            val url = "https://github.com/kushagrasinghx/BitChord/releases/download/v1.10.1/model_${model.name}"
            Http.client.newCall(Request.Builder().url(url).build()).execute().use { response ->
                model.outputStream().use { response.body!!.byteStream().copyTo(it) }
            }
        }
        val sha = MessageDigest.getInstance("SHA-256").digest(model.readBytes()).joinToString("") { "%02x".format(it) }
        assertEquals(AutomixModels.STEMS.sha256, sha)

        // Opened here first, for the runtime's own words on what it can't run (a missing operator).
        OrtEnvironment.getEnvironment().createSession(model.path, OrtSession.SessionOptions()).close()
        val separator = StemSeparator(modelPath = { model.path }, threads = 2)
        val silence = FloatArray(StemSeparator.SEGMENT_SAMPLES)
        assertNotNull("The stem model didn't run on this ONNX Runtime", separator.separate(silence, silence.copyOf()))
        separator.close()
    }

    /** Automix's models on the same runtime, when they are in the cache (adb push them there). */
    @Test
    fun automixModelsOpen() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        for (model in listOf(AutomixModels.BEAT, AutomixModels.VOCALS)) {
            val file = File(context.cacheDir, model.fileName)
            assumeTrue("Push ${model.fileName} to ${context.cacheDir}", file.length() == model.bytes)
            OrtEnvironment.getEnvironment().createSession(file.path, OrtSession.SessionOptions()).close()
        }
    }
}
