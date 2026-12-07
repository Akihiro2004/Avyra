package com.avyra.music

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class CredentialBackupPolicyTest {

    private fun rules(path: String): String = File("src/main/res/xml/$path").readText()

    /** Every credential or Keystore-bound store, and the party identity. */
    private val excluded = listOf(
        "avyra_tester.xml",
        "avyra_tester_secure.xml",
        "avyra_addon_auth.xml",
        "avyra_addon_auth_secure.xml",
        "avyra_listen_together.xml",
        "avyra_party_secret.xml",
        "avyra_party_secret_plain.xml",
    )

    @Test
    fun `addon token and tester credentials are excluded from backups`() {
        val backup = rules("backup_rules.xml")
        excluded.forEach { name -> assertTrue("$name missing from backup_rules", backup.contains(name)) }
    }

    @Test
    fun `legacy and current extraction rules exclude addon credentials`() {
        val extraction = rules("data_extraction_rules.xml")
        excluded.forEach { name -> assertTrue("$name missing from data_extraction_rules", extraction.contains(name)) }
    }

    @Test
    fun `settings stay in backup now that their credentials live in AuthStore`() {
        // AppSettings moves every credential into the encrypted AuthStore
        // (moveSecretsOutOfSettings), so the settings file itself is safe to
        // back up — excluding it would cost every user their settings on a
        // device transfer.
        listOf("backup_rules.xml", "data_extraction_rules.xml").forEach { file ->
            assertFalse("avyra_settings.xml must stay in $file", rules(file).contains("avyra_settings.xml"))
        }
    }
}
