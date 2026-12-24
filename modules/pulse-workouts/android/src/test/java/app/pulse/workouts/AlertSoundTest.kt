package app.pulse.workouts

import android.content.Context
import android.media.AudioManager
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class AlertSoundTest {
  /** Stretches of sound, in ms, split by 50 ms or more of silence. */
  private fun tones(pcm: ShortArray): List<Int> {
    val out = mutableListOf<Int>()
    var start = -1
    var last = -1
    pcm.forEachIndexed { i, v ->
      if (abs(v.toInt()) < 200) return@forEachIndexed
      if (start >= 0 && i - last > AlertSound.RATE / 20) { out += (last - start) * 1000 / AlertSound.RATE; start = i }
      if (start < 0) start = i
      last = i
    }
    if (start >= 0) out += (last - start) * 1000 / AlertSound.RATE
    return out
  }

  @Test fun oneLongToneBelowTheRangeAndThreeShortOnesAbove() {
    val low = tones(AlertSound.samples(false))
    val high = tones(AlertSound.samples(true))
    assertEquals(1, low.size)
    assertTrue(low[0] in 580..600)
    assertEquals(3, high.size)
    assertTrue(high.all { it in 165..180 })
  }

  @Test fun startsSilentAndNeverClips() {
    for (high in listOf(false, true)) {
      val pcm = AlertSound.samples(high)
      assertTrue(pcm.take(AlertSound.RATE * AlertSound.LEAD_MS / 1000).all { it.toInt() == 0 })
      assertTrue(pcm.maxOf { abs(it.toInt()) } < Short.MAX_VALUE)
      assertEquals(0, pcm.last().toInt())
    }
  }

  @Test fun asksOtherAppsToLowerTheirSoundAndStaysQuietWhenRefused() {
    val ctx: Context = RuntimeEnvironment.getApplication()
    val audio = shadowOf(ctx.getSystemService(AudioManager::class.java))
    audio.setNextFocusRequestResponse(AudioManager.AUDIOFOCUS_REQUEST_FAILED)
    assertFalse(AlertSound.play(ctx, true))
    assertEquals(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK, audio.lastAudioFocusRequest.audioFocusRequest.focusGain)
  }
}
