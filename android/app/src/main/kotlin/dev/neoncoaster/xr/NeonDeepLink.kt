package dev.neoncoaster.xr

/**
 * Pure normalization for the URL/intent parameters that cross between the
 * Android shell and the WebXR game (T04 track-id contract and T15 deep-link
 * parameter handoff).
 *
 * The web side owns the canonical track id table in `game/src/core/trackIds.ts`
 * (canonical `rainlineCity` plus the legacy `nightCity2077` alias). The Android
 * shell must accept both ids from old deep links / the currently bundled web
 * build and always emit the canonical id when it builds a launch URL.
 *
 * This object has no Android framework dependencies so the rules are covered by
 * JVM unit tests (`NeonDeepLinkTest`).
 */
object NeonDeepLink {
    /** Canonical track id after the 2077 -> Rainline City rename (T04). */
    const val TRACK_RAINLINE_CITY = "rainlineCity"

    /** Legacy internal track id kept as a permanent alias for old links/saves. */
    const val TRACK_LEGACY_NIGHT_CITY_2077 = "nightCity2077"

    const val TRACK_ARCANE_CASTLE = "arcaneCastle"
    const val TRACK_TIDEPOST = "tidepost"

    /**
     * Map any incoming track value to the canonical id the current web build
     * understands. Unknown/blank values fall back to Rainline City, matching the
     * historical default route.
     */
    fun normalizeTrack(raw: String?): String = when (raw?.trim()) {
        TRACK_RAINLINE_CITY -> TRACK_RAINLINE_CITY
        TRACK_LEGACY_NIGHT_CITY_2077 -> TRACK_RAINLINE_CITY
        TRACK_ARCANE_CASTLE -> TRACK_ARCANE_CASTLE
        TRACK_TIDEPOST -> TRACK_TIDEPOST
        else -> TRACK_RAINLINE_CITY
    }

    const val MODE_FULL_VR = "full_vr"
    const val MODE_COMFORT_VIGNETTE = "comfort_vignette"
    const val MODE_MR_PASSTHROUGH = "mr_passthrough"

    fun normalizeMode(raw: String?): String = when (raw?.trim()) {
        MODE_FULL_VR, MODE_COMFORT_VIGNETTE, MODE_MR_PASSTHROUGH -> raw.trim()
        else -> MODE_COMFORT_VIGNETTE
    }

    fun normalizeLang(raw: String?): String =
        if (raw?.trim() == "en-US") "en-US" else "zh-CN"

    /** WebXR session display mode derived from the gameplay comfort mode. */
    fun displayForMode(mode: String): String =
        if (mode == MODE_MR_PASSTHROUGH) "immersive-ar" else "immersive-vr"

    val KNOWN_CHALLENGES: Set<String> = setOf("arcade", "time_trial", "scenic", "mr_cockpit")

    /** Challenge/mode variant id; unknown values are dropped rather than forwarded. */
    fun normalizeChallenge(raw: String?): String? {
        val value = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return if (value in KNOWN_CHALLENGES) value else null
    }

    /** Parse the `muted=0|1` query parameter (also accepts true/false/yes). */
    fun parseMuted(raw: String?): Boolean = when (raw?.trim()?.lowercase()) {
        "1", "true", "yes" -> true
        else -> false
    }
}
