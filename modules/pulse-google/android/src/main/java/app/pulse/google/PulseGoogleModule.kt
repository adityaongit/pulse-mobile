package app.pulse.google

import android.app.Activity
import android.content.IntentSender
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Access tokens for the Google Health API from Google Play services' Authorization API. The OAuth client is the Android
 * client registered for the app's package and signing key in the owner's Google Cloud project: no client id or secret
 * ships in the app, no refresh token exists on the phone, and nothing here is stored or logged. A token lasts an hour;
 * once the owner has consented, `authorize` hands out a fresh one without any screen.
 */
class PulseGoogleModule : Module() {
  /** The call waiting for the consent screen's answer (OnActivityResult). */
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("PulseGoogle")

    /**
     * { accessToken, scopes } for `scopes`. When consent is needed: with `interactive`, Google's consent screen opens
     * and the call waits for it; without, it resolves null. Rejects with a stable code: UNAVAILABLE (no activity),
     * BUSY, CANCELLED, NETWORK, FAILED.
     */
    AsyncFunction("authorize") { scopes: List<String>, interactive: Boolean, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.reject("UNAVAILABLE", "No activity.", null)
      if (pending != null) return@AsyncFunction promise.reject("BUSY", "An authorization is already open.", null)
      val request = AuthorizationRequest.builder().setRequestedScopes(scopes.map { Scope(it) }).build()
      Identity.getAuthorizationClient(activity).authorize(request)
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            promise.resolve(tokenOf(result))
          } else if (!interactive) {
            promise.resolve(null)
          } else {
            val intent = result.pendingIntent
            if (intent == null) {
              promise.reject("FAILED", "No consent screen.", null)
            } else {
              pending = promise
              try {
                activity.startIntentSenderForResult(intent.intentSender, REQUEST, null, 0, 0, 0, null)
              } catch (e: IntentSender.SendIntentException) {
                pending = null
                promise.reject("FAILED", "The consent screen didn't open.", e)
              }
            }
          }
        }
        .addOnFailureListener { e -> promise.reject(codeOf(e), e.message, e) }
    }

    OnActivityResult { activity, payload ->
      if (payload.requestCode != REQUEST) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.reject("CANCELLED", "Consent was not given.", null)
        return@OnActivityResult
      }
      try {
        promise.resolve(tokenOf(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(payload.data)))
      } catch (e: ApiException) {
        promise.reject(codeOf(e), e.message, e)
      }
    }

    /** Drops a token Google refused from Play services' cache, so the next `authorize` mints a new one. */
    AsyncFunction("clearToken") { token: String, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.reject("UNAVAILABLE", "No activity.", null)
      Identity.getAuthorizationClient(activity).clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject(codeOf(e), e.message, e) }
    }
  }

  private fun tokenOf(r: AuthorizationResult): Map<String, Any?> = mapOf("accessToken" to r.accessToken, "scopes" to r.grantedScopes)

  private fun codeOf(e: Exception): String = when ((e as? ApiException)?.statusCode) {
    CommonStatusCodes.CANCELED -> "CANCELLED"
    CommonStatusCodes.NETWORK_ERROR -> "NETWORK"
    else -> "FAILED"
  }

  private companion object {
    const val REQUEST = 0x50ec
  }
}
