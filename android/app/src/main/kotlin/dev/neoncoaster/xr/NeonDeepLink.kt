package dev.neoncoaster.xr

import java.util.Locale

/**
 * Pure normalization for the URL/intent parameters that cross between the
 * Android shell and the WebXR game (T04 track-id contract and T15 deep-link
 * parameter handoff).
 *
 * The web side owns the canonical track id table in `game/src/core/trackIds.ts`
 * (commit B d1dded0, contract B-T04): canonical `rainlineCity` plus the
 * permanent legacy alias `nightCity2077`, with case/separator-tolerant key
 * normalization (`normalizeTrackIdKey`: trim, lower-case, strip every
 * non-alphanumeric character). This Kotlin object is the Android-shell mirror
 * of that exact table and rule set so old `neoncoaster://ride?track=…` links,
 * intent extras and PICO browser handoff URLs resolve identically on both
 * sides. The shell always emits the canonical id when it builds a launch URL;
 * unknown/blank incoming values fall back to Rainline City (the historical
 * default route, per the A-side rule in B-T04).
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
     * Tolerant id key mirroring `normalizeTrackIdKey` in
     * `game/src/core/trackIds.ts`: trim, lower-case with the root locale and
     * strip every non-alphanumeric character, so `NightCity-2077`,
     * `night_city_2077` and `nightcity2077` all normalize to the same key.
     */
    fun normalizeTrackIdKey(value: String): String =
        value.trim().lowercase(Locale.ROOT).replace(Regex("[^a-z0-9]+"), "")

    private val canonicalByKey: Map<String, String> = mapOf(
        normalizeTrackIdKey(TRACK_RAINLINE_CITY) to TRACK_RAINLINE_CITY,
        normalizeTrackIdKey(TRACK_ARCANE_CASTLE) to TRACK_ARCANE_CASTLE,
        normalizeTrackIdKey(TRACK_TIDEPOST) to TRACK_TIDEPOST,
    )

    private val legacyByKey: Map<String, String> = mapOf(
        normalizeTrackIdKey(TRACK_LEGACY_NIGHT_CITY_2077) to TRACK_RAINLINE_CITY,
    )

    /**
     * Resolve an incoming track value to a canonical id using the same order
     * as `resolveTrackId` in the web contract: exact canonical match, exact
     * legacy alias, then tolerant normalized-key match. Returns null for
     * null/blank/unknown values so callers can apply the shell default.
     */
    fun resolveTrack(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        when (trimmed) {
            TRACK_RAINLINE_CITY,
            TRACK_ARCANE_CASTLE,
            TRACK_TIDEPOST -> return trimmed
            TRACK_LEGACY_NIGHT_CITY_2077 -> return TRACK_RAINLINE_CITY
        }
        val key = normalizeTrackIdKey(trimmed)
        return canonicalByKey[key] ?: legacyByKey[key]
    }

    /**
     * Map any incoming track value to the canonical id the current web build
     * understands. Unknown/blank values fall back to Rainline City, matching
     * the historical default route.
     */
    fun normalizeTrack(raw: String?): String =
        resolveTrack(raw) ?: TRACK_RAINLINE_CITY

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
