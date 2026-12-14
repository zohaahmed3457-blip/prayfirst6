package com.prayfirst.android

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PrayFirstLocationManagerTest {

    @Test
    fun `extractPlaceParts preserves city area and formatted label for Karachi Gulshan-e-Iqbal`() {
        val parts = PrayFirstLocationProtocol.extractPlaceParts(
            locality = "Karachi",
            subLocality = "Gulshan-e-Iqbal",
            subAdminArea = "Karachi East District",
            adminArea = "Sindh",
            featureName = "Block 13-D",
            countryName = "Pakistan",
            countryCode = "pk"
        )

        assertEquals("Karachi", parts.cityName)
        assertEquals("Gulshan-e-Iqbal", parts.areaName)
        assertEquals("Pakistan", parts.countryName)
        assertEquals("PK", parts.countryCode)
        assertEquals("Karachi · Gulshan-e-Iqbal", parts.label)
    }

    @Test
    fun `extractPlaceParts falls back to subAdminArea and ignores duplicate city featureName`() {
        val parts = PrayFirstLocationProtocol.extractPlaceParts(
            locality = null,
            subLocality = null,
            subAdminArea = "Lahore",
            adminArea = "Punjab",
            featureName = "Lahore",
            countryName = "Pakistan",
            countryCode = "PK"
        )

        assertEquals("Lahore", parts.cityName)
        assertNull(parts.areaName)
        assertEquals("Lahore, Pakistan", parts.label)
    }

    @Test
    fun `resultToJson serializes success coordinates and place fields cleanly`() {
        val json = PrayFirstLocationProtocol.resultToJson(
            NativeLocationResult(
                status = "success",
                latitude = 24.9204,
                longitude = 67.0921,
                accuracyMeters = 18.5f,
                provider = "gps",
                cityName = "Karachi",
                areaName = "Gulshan-e-Iqbal",
                countryName = "Pakistan",
                countryCode = "PK",
                label = "Karachi · Gulshan-e-Iqbal"
            )
        )

        val obj = JSONObject(json)
        assertEquals("success", obj.getString("status"))
        assertEquals(24.9204, obj.getDouble("latitude"), 0.0001)
        assertEquals(67.0921, obj.getDouble("longitude"), 0.0001)
        assertEquals("Karachi", obj.getString("cityName"))
        assertEquals("Gulshan-e-Iqbal", obj.getString("areaName"))
        assertEquals("PK", obj.getString("countryCode"))
    }

    @Test
    fun `resultToJson serializes permission denied errors clearly`() {
        val json = PrayFirstLocationProtocol.resultToJson(
            NativeLocationResult.error(
                code = "permission_denied",
                message = "Location permission denied."
            )
        )

        val obj = JSONObject(json)
        assertEquals("error", obj.getString("status"))
        assertEquals("permission_denied", obj.getString("code"))
        assertTrue(obj.getString("message").contains("denied"))
    }
}
