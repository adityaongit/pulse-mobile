package app.pulse.workouts

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/**
 * The heart-rate alert's sound (#166): one long low tone under the range, three short high ones over it, the same shape
 * as the vibration. It plays at the media volume, through headphones when they are on, and asks other apps to lower
 * their sound while it lasts. Allowed with the screen off because the recording service runs in the foreground, started
 * from the open app (Android 15's and 17's rules for audio in the background).
 */
internal object AlertSound {
  const val RATE = 22_050
  /** Silence first: music needs a moment to go down, and Bluetooth headphones to wake. */
  const val LEAD_MS = 300
  private const val FADE_MS = 8

  fun samples(high: Boolean): ShortArray {
    val tones = if (high) 3 else 1
    val hz = if (high) 1_175.0 else 440.0
    val tone = ms(if (high) 180 else 600)
    val gap = ms(120)
    val fade = ms(FADE_MS)
    val out = ShortArray(ms(LEAD_MS) + tones * tone + (tones - 1) * gap)
    for (k in 0 until tones) {
      val at = ms(LEAD_MS) + k * (tone + gap)
      for (i in 0 until tone) {
        // Eased in and out, or each tone starts and ends with a click.
        val level = min(1.0, min(i, tone - 1 - i).toDouble() / fade)
        out[at + i] = (sin(2 * PI * hz * i / RATE) * level * 0.8 * Short.MAX_VALUE).toInt().toShort()
      }
    }
    return out
  }
  private fun ms(n: Int) = RATE * n / 1000

  /** Plays it; false when the phone refuses (a call is on) or cannot, so the caller can vibrate instead. */
  fun play(ctx: Context, high: Boolean): Boolean {
    val manager = ctx.getSystemService(AudioManager::class.java) ?: return false
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).build()
    if (manager.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
    var track: AudioTrack? = null
    try {
      val pcm = samples(high)
      track = AudioTrack.Builder().setAudioAttributes(attributes)
        .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
        .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(pcm.size * 2).build()
      check(track.write(pcm, 0, pcm.size) == pcm.size)
      track.play()
      val playing = track
      // On the main thread, not the service's: Finish stops that one, and the music has to come back up.
      Handler(Looper.getMainLooper()).postDelayed({
        playing.release()
        manager.abandonAudioFocusRequest(focus)
      }, pcm.size * 1000L / RATE + 300)
      return true
    } catch (_: Exception) {
      track?.release()
      manager.abandonAudioFocusRequest(focus)
      return false
    }
  }
}
