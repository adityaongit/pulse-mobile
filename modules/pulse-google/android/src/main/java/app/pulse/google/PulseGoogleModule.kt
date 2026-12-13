package app.pulse.google

import android.app.Activity
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

/**
 * Access tokens for the Google Health API from Google Play services' Authorization API. The OAuth client is the Android
 * client registered for the app's package and signing key in the owner's Google Cloud project: no client id or secret
 * ships in the app, no refresh token exists on the phone, and nothing here is stored or logged. A token lasts an hour;
 * once the owner has consented, `authorize` hands out a fresh one without any screen.
 */
class PulseGoogleModule : Module() {
  private val lock = Any()
  /** The call waiting for the consent screen's answer (OnActivityResult). */
  private var pending: Promise? = null

  private fun setPending(promise: Promise): Boolean = synchronized(lock) {
    if (pending != null) return false
    pending = promise
    true
  }

  private fun clearPending(expected: Promise? = null): Promise? = synchronized(lock) {
    val current = pending ?: return null
    if (expected != null && current !== expected) return null
    pending = null
    current
  }

  override fun definition() = ModuleDefinition {
    Name("PulseGoogle")

    /**
     * { accessToken, scopes } for `scopes`. When consent is needed: with `interactive`, Google's consent screen opens
     * and the call waits for it; without, it resolves null. Rejects with a stable code: UNAVAILABLE (no activity),
     * BUSY, CANCELLED, NETWORK, DEVELOPER (Play services found no Android OAuth client for this package and signing
     * key), FAILED.
     */
    AsyncFunction("authorize") { scopes: List<String>, interactive: Boolean, promise: Promise ->
      val activity = appContext.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }
        ?: return@AsyncFunction promise.reject("UNAVAILABLE", "No activity.", null)
      if (synchronized(lock) { pending != null }) return@AsyncFunction promise.reject("BUSY", "An authorization is already open.", null)
      val request = AuthorizationRequest.builder().setRequestedScopes(scopes.map { Scope(it) }).build()
      Identity.getAuthorizationClient(activity).authorize(request)
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            promise.resolve(tokenOf(result))
          } else if (!interactive) {
            promise.resolve(null)
          } else {
            val intent = result.pendingIntent
            val current = appContext.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }
            if (intent == null) {
              promise.reject("FAILED", "No consent screen.", null)
            } else if (current == null) {
              promise.reject("UNAVAILABLE", "No activity.", null)
            } else if (!setPending(promise)) {
              promise.reject("BUSY", "An authorization is already open.", null)
            } else {
              try {
                current.startIntentSenderForResult(intent.intentSender, REQUEST, null, 0, 0, 0, null)
              } catch (e: Exception) {
                if (clearPending(promise) != null) promise.reject("FAILED", "The consent screen didn't open.", e)
              }
            }
          }
        }
        .addOnFailureListener { e -> promise.reject(codeOf(e), e.message, e) }
        .addOnCanceledListener { promise.reject("CANCELLED", "Authorization cancelled.", null) }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { activity, payload ->
      if (payload.requestCode != REQUEST) return@OnActivityResult
      val promise = clearPending() ?: return@OnActivityResult
      if (payload.resultCode != Activity.RESULT_OK) {
        // A closed screen is a cancel (Google's "Access blocked" page ends this way too), unless its answer says Play
        // services found no client for this build or had no network.
        val why = try {
          payload.data?.let { Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(it) }
          null
        } catch (e: ApiException) {
          codeOf(e)
        }
        promise.reject(if (why == "DEVELOPER" || why == "NETWORK") why else "CANCELLED", "Consent was not given.", null)
        return@OnActivityResult
      }
      try {
        promise.resolve(tokenOf(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(payload.data)))
      } catch (e: ApiException) {
        promise.reject(codeOf(e), e.message, e)
      }
    }

    OnActivityDestroys { clearPending()?.reject("CANCELLED", "Activity destroyed.", null) }

    OnDestroy { clearPending()?.reject("CANCELLED", "Module destroyed.", null) }

    /** Drops a token Google refused from Play services' cache, so the next `authorize` mints a new one. */
    AsyncFunction("clearToken") { token: String, promise: Promise ->
      val activity = appContext.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }
        ?: return@AsyncFunction promise.reject("UNAVAILABLE", "No activity.", null)
      Identity.getAuthorizationClient(activity).clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject(codeOf(e), e.message, e) }
        .addOnCanceledListener { promise.reject("CANCELLED", "Clear token cancelled.", null) }
    }

    /**
     * What the Android OAuth client in the owner's Google Cloud project must name for Play services to match this
     * build: { packageName, sha1 }, the SHA-1 of the certificate that signed the installed APK as AA:BB:… (one per
     * signer). It is read from the phone, so it is right for any build: debug, a sideloaded APK, EAS or Play. Null
     * when it can't be read.
     */
    Function("androidClient") { androidClient() }
  }

  private fun tokenOf(r: AuthorizationResult): Map<String, Any?> = mapOf("accessToken" to r.accessToken, "scopes" to r.grantedScopes)

  private fun codeOf(e: Exception): String = when ((e as? ApiException)?.statusCode) {
    CommonStatusCodes.CANCELED -> "CANCELLED"
    CommonStatusCodes.NETWORK_ERROR -> "NETWORK"
    CommonStatusCodes.DEVELOPER_ERROR -> "DEVELOPER"
    else -> "FAILED"
  }

  private fun androidClient(): Map<String, Any>? {
    val ctx = appContext.reactContext ?: return null
    return try {
      val sha1 = signers(ctx.packageManager, ctx.packageName).map { sig -> MessageDigest.getInstance("SHA-1").digest(sig.toByteArray()).joinToString(":") { "%02X".format(it) } }
      if (sha1.isEmpty()) null else mapOf("packageName" to ctx.packageName, "sha1" to sha1)
    } catch (e: Exception) {
      null
    }
  }

  /** The certificates the installed APK is signed with now: each signer's, or after a key rotation the newest. */
  @Suppress("DEPRECATION")
  private fun signers(pm: PackageManager, name: String): List<Signature> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val info = pm.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo
      when {
        info == null -> emptyList()
        info.hasMultipleSigners() -> info.apkContentsSigners?.toList().orEmpty()
        else -> listOfNotNull(info.signingCertificateHistory?.lastOrNull())
      }
    } else {
      pm.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures?.toList().orEmpty()
    }

  private companion object {
    const val REQUEST = 0x50ec
  }
}
