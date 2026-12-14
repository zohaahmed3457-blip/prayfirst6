package com.prayfirst.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class NativePlaceParts(
    val cityName: String?,
    val areaName: String?,
    val countryName: String?,
    val countryCode: String?,
    val label: String?
)

data class NativeLocationResult(
    val status: String,
    val code: String? = null,
    val message: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val accuracyMeters: Float? = null,
    val provider: String? = null,
    val cityName: String? = null,
    val areaName: String? = null,
    val countryName: String? = null,
    val countryCode: String? = null,
    val label: String? = null
) {
    companion object {
        fun error(code: String, message: String): NativeLocationResult {
            return NativeLocationResult(
                status = "error",
                code = code,
                message = message
            )
        }
    }
}

object PrayFirstLocationProtocol {
    fun extractPlaceParts(
        locality: String?,
        subLocality: String?,
        subAdminArea: String?,
        adminArea: String?,
        featureName: String?,
        countryName: String?,
        countryCode: String?
    ): NativePlaceParts {
        val cleanCity = cleanSegment(locality)
            ?: cleanSegment(subAdminArea)
            ?: cleanSegment(adminArea)
        val cleanCountry = cleanSegment(countryName)
        val cleanCountryCode = cleanSegment(countryCode)?.uppercase(Locale.US)

        val rawArea = cleanSegment(subLocality)
            ?: cleanSegment(featureName)?.takeUnless { candidate ->
                looksLikeStreetNumberOrCoord(candidate) ||
                    candidate.equals(cleanCity, ignoreCase = true) ||
                    candidate.equals(cleanCountry, ignoreCase = true)
            }

        val cleanArea = rawArea?.takeUnless { candidate ->
            candidate.equals(cleanCity, ignoreCase = true) ||
                candidate.equals(cleanCountry, ignoreCase = true)
        }

        val label = when {
            cleanCity != null && cleanArea != null -> "$cleanCity · $cleanArea"
            cleanCity != null && cleanCountry != null -> "$cleanCity, $cleanCountry"
            cleanCity != null -> cleanCity
            cleanArea != null && cleanCountry != null -> "$cleanArea, $cleanCountry"
            cleanCountry != null -> cleanCountry
            else -> null
        }

        return NativePlaceParts(
            cityName = cleanCity,
            areaName = cleanArea,
            countryName = cleanCountry,
            countryCode = cleanCountryCode,
            label = label
        )
    }

    fun fromAndroidAddress(address: Address?): NativePlaceParts {
        if (address == null) {
            return NativePlaceParts(null, null, null, null, null)
        }
        return extractPlaceParts(
            locality = address.locality,
            subLocality = address.subLocality,
            subAdminArea = address.subAdminArea,
            adminArea = address.adminArea,
            featureName = address.featureName,
            countryName = address.countryName,
            countryCode = address.countryCode
        )
    }

    fun resultToJson(result: NativeLocationResult): String {
        val obj = JSONObject()
        obj.put("status", result.status)
        if (!result.code.isNullOrBlank()) obj.put("code", result.code)
        if (!result.message.isNullOrBlank()) obj.put("message", result.message)
        if (result.latitude != null && result.latitude.isFinite()) obj.put("latitude", result.latitude)
        if (result.longitude != null && result.longitude.isFinite()) obj.put("longitude", result.longitude)
        if (result.accuracyMeters != null && result.accuracyMeters.isFinite()) obj.put("accuracyMeters", result.accuracyMeters.toDouble())
        if (!result.provider.isNullOrBlank()) obj.put("provider", result.provider)
        if (!result.cityName.isNullOrBlank()) obj.put("cityName", result.cityName)
        if (!result.areaName.isNullOrBlank()) obj.put("areaName", result.areaName)
        if (!result.countryName.isNullOrBlank()) obj.put("countryName", result.countryName)
        if (!result.countryCode.isNullOrBlank()) obj.put("countryCode", result.countryCode)
        if (!result.label.isNullOrBlank()) obj.put("label", result.label)
        return obj.toString()
    }

    private fun cleanSegment(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        return trimmed.ifEmpty { null }
    }

    private fun looksLikeStreetNumberOrCoord(value: String): Boolean {
        if (value.all { it.isDigit() || it == '-' || it == '+' || it == '/' || it == ' ' }) {
            return true
        }
        if (value.contains("°") || value.matches(Regex("^-?\\d+(\\.\\d+)?\\s*,\\s*-?\\d+(\\.\\d+)?$"))) {
            return true
        }
        return false
    }
}

class PrayFirstLocationManager(context: Context) {
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val geocodeExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var activeCancellationSignals: List<CancellationSignal> = emptyList()

    @Volatile
    private var activeLegacyListeners: List<LocationListener> = emptyList()

    fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            appContext,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(
            appContext,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @SuppressLint("MissingPermission")
    fun fetchCurrentLocation(callback: (NativeLocationResult) -> Unit) {
        if (!hasLocationPermission()) {
            callback(
                NativeLocationResult.error(
                    code = "permission_denied",
                    message = "Location permission was denied. Enable location access or select your city manually."
                )
            )
            return
        }

        val locationManager = appContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (locationManager == null) {
            callback(
                NativeLocationResult.error(
                    code = "unavailable",
                    message = "Android Location service is unavailable on this device."
                )
            )
            return
        }

        val isEnabled = runCatching { LocationManagerCompat.isLocationEnabled(locationManager) }
            .getOrDefault(false)
        if (!isEnabled) {
            callback(
                NativeLocationResult.error(
                    code = "location_disabled",
                    message = "Device GPS / Location is turned off. Turn on Location or choose your city manually."
                )
            )
            return
        }

        val providers = buildCandidateProviders(locationManager)
        val cachedBest = findRecentCachedLocation(locationManager, providers, maxAgeMs = 15 * 60 * 1000L)

        // If a very fresh cached fix (< 45s, decent accuracy) exists and no active provider is available, return it directly.
        val nowMs = System.currentTimeMillis()
        if (providers.isEmpty()) {
            if (cachedBest != null) {
                reverseGeocodeAndReturn(cachedBest, callback)
            } else {
                callback(
                    NativeLocationResult.error(
                        code = "unavailable",
                        message = "No active GPS or network location provider is available right now."
                    )
                )
            }
            return
        }

        if (cachedBest != null && nowMs - cachedBest.time <= 45_000L && cachedBest.accuracy <= 100f) {
            reverseGeocodeAndReturn(cachedBest, callback)
            return
        }

        cancelOngoingRequests(locationManager)

        val completed = AtomicBoolean(false)
        val signals = mutableListOf<CancellationSignal>()
        val listeners = mutableListOf<LocationListener>()

        val finishWithLocation: (Location) -> Unit = { loc ->
            if (completed.compareAndSet(false, true)) {
                cancelOngoingRequests(locationManager)
                reverseGeocodeAndReturn(loc, callback)
            }
        }

        val timeoutRunnable = Runnable {
            if (completed.compareAndSet(false, true)) {
                cancelOngoingRequests(locationManager)
                if (cachedBest != null) {
                    Log.i(TAG, "Active GPS fix timed out; falling back to recent cached fix")
                    reverseGeocodeAndReturn(cachedBest, callback)
                } else {
                    callback(
                        NativeLocationResult.error(
                            code = "timeout",
                            message = "Unable to get a GPS lock in time. Step near a window or select your city manually."
                        )
                    )
                }
            }
        }
        mainHandler.postDelayed(timeoutRunnable, LOCATION_TIMEOUT_MS)

        val onFinishWrap: (Location?) -> Unit = { location ->
            if (location != null && location.latitude.isFinite() && location.longitude.isFinite()) {
                mainHandler.removeCallbacks(timeoutRunnable)
                finishWithLocation(location)
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            for (provider in providers) {
                try {
                    val signal = CancellationSignal()
                    signals.add(signal)
                    locationManager.getCurrentLocation(
                        provider,
                        signal,
                        appContext.mainExecutor
                    ) { location ->
                        onFinishWrap(location)
                    }
                } catch (t: Throwable) {
                    Log.w(TAG, "getCurrentLocation failed for provider=$provider", t)
                }
            }
            activeCancellationSignals = signals
        } else {
            for (provider in providers) {
                try {
                    val listener = object : LocationListener {
                        override fun onLocationChanged(location: Location) {
                            onFinishWrap(location)
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                        override fun onProviderEnabled(provider: String) {}
                        override fun onProviderDisabled(provider: String) {}
                    }
                    listeners.add(listener)
                    @Suppress("DEPRECATION")
                    locationManager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
                } catch (t: Throwable) {
                    Log.w(TAG, "requestSingleUpdate failed for provider=$provider", t)
                }
            }
            activeLegacyListeners = listeners
        }

        if (signals.isEmpty() && listeners.isEmpty()) {
            mainHandler.removeCallbacks(timeoutRunnable)
            if (completed.compareAndSet(false, true)) {
                if (cachedBest != null) {
                    reverseGeocodeAndReturn(cachedBest, callback)
                } else {
                    callback(
                        NativeLocationResult.error(
                            code = "unavailable",
                            message = "Unable to start GPS location request on this device."
                        )
                    )
                }
            }
        }
    }

    fun cancelOngoing() {
        val locationManager = appContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        cancelOngoingRequests(locationManager)
    }

    private fun cancelOngoingRequests(locationManager: LocationManager?) {
        activeCancellationSignals.forEach { signal ->
            runCatching { signal.cancel() }
        }
        activeCancellationSignals = emptyList()

        if (locationManager != null) {
            activeLegacyListeners.forEach { listener ->
                runCatching { locationManager.removeUpdates(listener) }
            }
        }
        activeLegacyListeners = emptyList()
    }

    private fun buildCandidateProviders(locationManager: LocationManager): List<String> {
        val enabledProviders = runCatching { locationManager.getProviders(true) }
            .getOrDefault(emptyList())
            .toSet()

        val ordered = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && enabledProviders.contains(LocationManager.FUSED_PROVIDER)) {
            ordered.add(LocationManager.FUSED_PROVIDER)
        }
        if (enabledProviders.contains(LocationManager.GPS_PROVIDER)) {
            ordered.add(LocationManager.GPS_PROVIDER)
        }
        if (enabledProviders.contains(LocationManager.NETWORK_PROVIDER)) {
            ordered.add(LocationManager.NETWORK_PROVIDER)
        }
        return ordered
    }

    @SuppressLint("MissingPermission")
    private fun findRecentCachedLocation(
        locationManager: LocationManager,
        providers: List<String>,
        maxAgeMs: Long
    ): Location? {
        val allProviders = (providers + LocationManager.GPS_PROVIDER + LocationManager.NETWORK_PROVIDER + LocationManager.PASSIVE_PROVIDER)
            .distinct()
        val nowMs = System.currentTimeMillis()
        var best: Location? = null
        for (provider in allProviders) {
            val loc = runCatching { locationManager.getLastKnownLocation(provider) }.getOrNull() ?: continue
            if (!loc.latitude.isFinite() || !loc.longitude.isFinite()) continue
            if (nowMs - loc.time > maxAgeMs) continue
            if (best == null || loc.time > best.time) {
                best = loc
            }
        }
        return best
    }

    private fun reverseGeocodeAndReturn(
        location: Location,
        callback: (NativeLocationResult) -> Unit
    ) {
        val lat = location.latitude
        val lon = location.longitude
        val accuracy = if (location.hasAccuracy()) location.accuracy else null
        val provider = location.provider

        val deliver: (NativePlaceParts) -> Unit = { parts ->
            callback(
                NativeLocationResult(
                    status = "success",
                    latitude = lat,
                    longitude = lon,
                    accuracyMeters = accuracy,
                    provider = provider,
                    cityName = parts.cityName,
                    areaName = parts.areaName,
                    countryName = parts.countryName,
                    countryCode = parts.countryCode,
                    label = parts.label
                )
            )
        }

        if (!Geocoder.isPresent()) {
            deliver(NativePlaceParts(null, null, null, null, null))
            return
        }

        val geocoder = Geocoder(appContext, Locale.getDefault())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val delivered = AtomicBoolean(false)
            val fallbackTimer = Runnable {
                if (delivered.compareAndSet(false, true)) {
                    deliver(NativePlaceParts(null, null, null, null, null))
                }
            }
            mainHandler.postDelayed(fallbackTimer, GEOCODE_TIMEOUT_MS)
            try {
                geocoder.getFromLocation(lat, lon, 1, object : Geocoder.GeocodeListener {
                    override fun onGeocode(addresses: MutableList<Address>) {
                        mainHandler.removeCallbacks(fallbackTimer)
                        if (delivered.compareAndSet(false, true)) {
                            deliver(PrayFirstLocationProtocol.fromAndroidAddress(addresses.firstOrNull()))
                        }
                    }

                    override fun onError(errorMessage: String?) {
                        mainHandler.removeCallbacks(fallbackTimer)
                        Log.w(TAG, "Android Geocoder failed cleanly: $errorMessage")
                        if (delivered.compareAndSet(false, true)) {
                            deliver(NativePlaceParts(null, null, null, null, null))
                        }
                    }
                })
            } catch (t: Throwable) {
                mainHandler.removeCallbacks(fallbackTimer)
                Log.w(TAG, "Geocoder API 33 threw cleanly", t)
                if (delivered.compareAndSet(false, true)) {
                    deliver(NativePlaceParts(null, null, null, null, null))
                }
            }
        } else {
            geocodeExecutor.execute {
                val parts = try {
                    @Suppress("DEPRECATION")
                    val addresses = geocoder.getFromLocation(lat, lon, 1)
                    PrayFirstLocationProtocol.fromAndroidAddress(addresses?.firstOrNull())
                } catch (t: Throwable) {
                    Log.w(TAG, "Geocoder legacy lookup skipped safely", t)
                    NativePlaceParts(null, null, null, null, null)
                }
                deliver(parts)
            }
        }
    }

    companion object {
        private const val TAG = "PrayFirstLocationMgr"
        private const val LOCATION_TIMEOUT_MS = 10_000L
        private const val GEOCODE_TIMEOUT_MS = 3_500L
    }
}
