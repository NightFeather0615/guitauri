package cc.nightfeather.guitauri

import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // The window reaches under the bars of the system, and the page knows
    // nothing of them. So the page is kept clear of them, of a cutout in
    // the screen, and of the keyboard while it is up.
    val content = findViewById<View>(android.R.id.content)
    paintBehindBars(content, resources.configuration)
    WindowCompat.getInsetsController(window, content).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    paintBehindBars(findViewById(android.R.id.content), newConfig)
  }

  /**
   * Gives what shows behind the bars of the system the colour of what the
   * page has next to them: its ground, and in a narrow window, where the
   * page has its navigation along the bottom, the white of that below.
   */
  private fun paintBehindBars(content: View, configuration: Configuration) {
    val ground = Color.rgb(0xF2, 0xF3, 0xF5)
    // As wide as the page has to be to keep its navigation at the side.
    val narrow = configuration.screenWidthDp <= 640
    content.background =
      if (narrow && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        GradientDrawable().apply {
          orientation = GradientDrawable.Orientation.TOP_BOTTOM
          setColors(intArrayOf(ground, ground, Color.WHITE, Color.WHITE), floatArrayOf(0f, 0.5f, 0.5f, 1f))
        }
      } else {
        ColorDrawable(ground)
      }
  }
}
