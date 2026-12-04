package dev.neoncoaster.xr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NeonDeepLinkTest {
    @Test
    fun normalizeTrackMapsLegacyIdToCanonicalRainlineCity() {
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack("rainlineCity"))
        // T04 permanent alias: old scheme deep links and old web builds still work.
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack("nightCity2077"))
        assertEquals(NeonDeepLink.TRACK_ARCANE_CASTLE, NeonDeepLink.normalizeTrack("arcaneCastle"))
        assertEquals(NeonDeepLink.TRACK_TIDEPOST, NeonDeepLink.normalizeTrack("tidepost"))
    }

    @Test
    fun normalizeTrackDefaultsUnknownAndBlankToRainlineCity() {
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack(null))
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack(""))
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack("  "))
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack("someFutureRoute"))
        // Whitespace-padded legacy id is still recognized.
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack(" nightCity2077 "))
    }

    @Test
    fun normalizeTrackAcceptsTolerantVariantSpellingsLikeWebTrackIdsContract() {
        // Mirror game/src/__tests__/trackIds.test.ts variant matrix (B-T04/d1dded0):
        // trim + lower-case + strip non-alphanumerics must resolve every legacy
        // spelling to the canonical Rainline City id.
        val legacyVariants = listOf(
            "NightCity2077",
            "NIGHTCITY2077",
            "night-city-2077",
            "night_city_2077",
            "nightcity2077",
            "  nightCity2077  ",
            "NightCity-2077",
        )
        for (variant in legacyVariants) {
            assertEquals("variant=$variant", NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack(variant))
        }
        // Canonical ids also survive separator/case variants; the normalized key
        // of the camelCase id equals the normalized display spelling.
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.normalizeTrack("Rainline City"))
        assertEquals(NeonDeepLink.TRACK_ARCANE_CASTLE, NeonDeepLink.normalizeTrack("Arcane-Castle"))
        assertEquals(NeonDeepLink.TRACK_ARCANE_CASTLE, NeonDeepLink.normalizeTrack("arcane_castle"))
        assertEquals(NeonDeepLink.TRACK_TIDEPOST, NeonDeepLink.normalizeTrack("TIDEPOST"))
        // The key normalizer itself matches the web rule exactly.
        assertEquals("nightcity2077", NeonDeepLink.normalizeTrackIdKey("Night-City_2077"))
        assertEquals("rainlinecity", NeonDeepLink.normalizeTrackIdKey("  Rainline City "))
    }

    @Test
    fun resolveTrackReturnsCanonicalOrNullWithoutShellDefault() {
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.resolveTrack("rainlineCity"))
        assertEquals(NeonDeepLink.TRACK_RAINLINE_CITY, NeonDeepLink.resolveTrack("nightCity2077"))
        assertEquals(NeonDeepLink.TRACK_ARCANE_CASTLE, NeonDeepLink.resolveTrack("arcaneCastle"))
        assertEquals(NeonDeepLink.TRACK_TIDEPOST, NeonDeepLink.resolveTrack("tidepost"))
        // Partial brand spellings are intentionally not aliases (mirrors the
        // web trackIds.test.ts unknown-input cases).
        assertNull(NeonDeepLink.resolveTrack("nightCity"))
        assertNull(NeonDeepLink.resolveTrack("rainline"))
        assertNull(NeonDeepLink.resolveTrack("cyberpunk"))
        assertNull(NeonDeepLink.resolveTrack(null))
        assertNull(NeonDeepLink.resolveTrack(""))
        assertNull(NeonDeepLink.resolveTrack("   "))
        assertNull(NeonDeepLink.resolveTrack("someFutureRoute"))
    }

    @Test
    fun normalizeModeKeepsKnownModesAndDefaultsToComfort() {
        assertEquals(NeonDeepLink.MODE_FULL_VR, NeonDeepLink.normalizeMode("full_vr"))
        assertEquals(NeonDeepLink.MODE_COMFORT_VIGNETTE, NeonDeepLink.normalizeMode("comfort_vignette"))
        assertEquals(NeonDeepLink.MODE_MR_PASSTHROUGH, NeonDeepLink.normalizeMode("mr_passthrough"))
        assertEquals(NeonDeepLink.MODE_COMFORT_VIGNETTE, NeonDeepLink.normalizeMode(null))
        assertEquals(NeonDeepLink.MODE_COMFORT_VIGNETTE, NeonDeepLink.normalizeMode("bogus"))
    }

    @Test
    fun normalizeLangOnlyAcceptsEnUs() {
        assertEquals("en-US", NeonDeepLink.normalizeLang("en-US"))
        assertEquals("zh-CN", NeonDeepLink.normalizeLang("zh-CN"))
        assertEquals("zh-CN", NeonDeepLink.normalizeLang("en"))
        assertEquals("zh-CN", NeonDeepLink.normalizeLang(null))
    }

    @Test
    fun displayForModeMapsMrToImmersiveAr() {
        assertEquals("immersive-ar", NeonDeepLink.displayForMode(NeonDeepLink.MODE_MR_PASSTHROUGH))
        assertEquals("immersive-vr", NeonDeepLink.displayForMode(NeonDeepLink.MODE_FULL_VR))
        assertEquals("immersive-vr", NeonDeepLink.displayForMode(NeonDeepLink.MODE_COMFORT_VIGNETTE))
    }

    @Test
    fun normalizeChallengeAcceptsKnownVariantsAndDropsOthers() {
        for (challenge in listOf("arcade", "time_trial", "scenic", "mr_cockpit")) {
            assertEquals(challenge, NeonDeepLink.normalizeChallenge(challenge))
        }
        assertNull(NeonDeepLink.normalizeChallenge(null))
        assertNull(NeonDeepLink.normalizeChallenge(""))
        assertNull(NeonDeepLink.normalizeChallenge("ranked_2077"))
    }

    @Test
    fun parseMutedAcceptsCommonTruthyValues() {
        assertTrue(NeonDeepLink.parseMuted("1"))
        assertTrue(NeonDeepLink.parseMuted("true"))
        assertTrue(NeonDeepLink.parseMuted("YES"))
        assertFalse(NeonDeepLink.parseMuted("0"))
        assertFalse(NeonDeepLink.parseMuted("false"))
        assertFalse(NeonDeepLink.parseMuted(null))
        assertFalse(NeonDeepLink.parseMuted(""))
    }
}
