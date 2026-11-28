package expo.modules.rabatouch

import android.content.Context
import android.graphics.Rect
import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.accessibility.AccessibilityEvent
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.customview.widget.ExploreByTouchHelper
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

// One part of the board, in dp, in TalkBack's swipe order. A line carries its
// points (x0, y0, x1, y1, …); a mark carries its centre and size.
class RabaNode : Record {
  @Field val id: String = ""
  @Field val label: String = ""
  @Field val kind: String = "mark"
  @Field val role: String = ""
  @Field val points: List<Double> = emptyList()
  @Field val x: Double = 0.0
  @Field val y: Double = 0.0
  @Field val w: Double = 0.0
  @Field val h: Double = 0.0
}

// A transparent layer over the drawn board. React Native cannot read the hover
// events TalkBack turns a sliding finger into, so this view does: it reports
// the finger to JS for the tone and vibration with or without TalkBack, and it
// exposes every board part as a virtual accessibility node, so TalkBack can
// focus "Titik B" by touch or by swipe.
class RabaTouchView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // Moves coalesce: JS only needs the latest finger position.
  private val onExplore by EventDispatcher<Map<String, Any>> { 0.toShort() }
  private val onTouching by EventDispatcher<Map<String, Any>>()
  private val onFocusNode by EventDispatcher<Map<String, Any>>()

  private val density = resources.displayMetrics.density
  private var nodes: List<RabaNode> = emptyList()
  private var tolerance = 24f * density
  private val helper = Helper()

  init {
    ViewCompat.setAccessibilityDelegate(this, helper)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    setWillNotDraw(true)
  }

  fun setNodes(next: List<RabaNode>) {
    nodes = next
    helper.invalidateRoot()
  }

  fun setTolerance(dp: Double) {
    tolerance = (dp * density).toFloat()
  }

  // What TalkBack says on the board itself, before its parts.
  fun setHostLabel(label: String) {
    contentDescription = label
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    helper.invalidateRoot()
  }

  // With TalkBack on, a sliding finger arrives here as hover events. The view
  // claims every hover, even over empty canvas: the helper alone returns false
  // there, and then the parent stops sending moves and the final exit, so the
  // finger would never be reported as lifted.
  override fun dispatchHoverEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_HOVER_ENTER -> {
        onTouching(mapOf("down" to true))
        explore(event, "hover")
      }
      MotionEvent.ACTION_HOVER_MOVE -> explore(event, "hover")
      MotionEvent.ACTION_HOVER_EXIT -> onTouching(mapOf("down" to false))
      else -> return helper.dispatchHoverEvent(event) || super.dispatchHoverEvent(event)
    }
    helper.dispatchHoverEvent(event)
    return true
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        onTouching(mapOf("down" to true))
        explore(event, "touch")
      }
      MotionEvent.ACTION_MOVE -> explore(event, "touch")
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> onTouching(mapOf("down" to false))
    }
    return true
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    helper.dispatchKeyEvent(event) || super.dispatchKeyEvent(event)

  override fun onFocusChanged(gainFocus: Boolean, direction: Int, previouslyFocusedRect: Rect?) {
    super.onFocusChanged(gainFocus, direction, previouslyFocusedRect)
    helper.onFocusChanged(gainFocus, direction, previouslyFocusedRect)
  }

  // The part under the finger is decided here only, with the same rules TalkBack
  // uses, so the tone, the readout and TalkBack's focus always agree.
  private fun explore(event: MotionEvent, source: String) {
    val id = nodes.getOrNull(hit(event.x, event.y))?.id ?: ""
    onExplore(mapOf("x" to event.x / density, "y" to event.y / density, "id" to id, "source" to source))
  }

  // Mirrors hitTest in src/lib/board.ts: marks win over lines, and curves win
  // over axes, so a finger on a crossing finds the content.
  private fun hit(px: Float, py: Float): Int {
    nodes.forEachIndexed { i, n ->
      if (n.kind == "mark") {
        val hw = max((n.w * density / 2).toFloat(), tolerance)
        val hh = max((n.h * density / 2).toFloat(), tolerance)
        if (abs(px - n.x * density) <= hw && abs(py - n.y * density) <= hh) return i
      }
    }
    for (role in listOf("curve", "link", "axis")) {
      nodes.forEachIndexed { i, n ->
        if (n.kind == "line" && n.role == role && near(n, px, py)) return i
      }
    }
    return -1
  }

  private fun near(n: RabaNode, px: Float, py: Float): Boolean {
    val p = n.points
    var i = 2
    while (i + 1 < p.size) {
      val ax = p[i - 2] * density
      val ay = p[i - 1] * density
      val bx = p[i] * density
      val by = p[i + 1] * density
      val dx = bx - ax
      val dy = by - ay
      val len = dx * dx + dy * dy
      val t = if (len == 0.0) 0.0 else ((px - ax) * dx + (py - ay) * dy) / len
      val c = t.coerceIn(0.0, 1.0)
      if (hypot(px - (ax + c * dx), py - (ay + c * dy)) <= tolerance) return true
      i += 2
    }
    return false
  }

  // Where TalkBack draws its focus box: at least 48 dp, the Android minimum.
  private fun bounds(n: RabaNode): Rect {
    val half = 24f * density
    if (n.kind == "mark") {
      val hw = max((n.w * density / 2).toFloat(), half)
      val hh = max((n.h * density / 2).toFloat(), half)
      val cx = (n.x * density).toFloat()
      val cy = (n.y * density).toFloat()
      return clamp(Rect((cx - hw).toInt(), (cy - hh).toInt(), (cx + hw).toInt(), (cy + hh).toInt()))
    }
    var l = Float.MAX_VALUE
    var t = Float.MAX_VALUE
    var r = -Float.MAX_VALUE
    var b = -Float.MAX_VALUE
    var i = 0
    while (i + 1 < n.points.size) {
      val x = (n.points[i] * density).toFloat()
      val y = (n.points[i + 1] * density).toFloat()
      l = min(l, x); t = min(t, y); r = max(r, x); b = max(b, y)
      i += 2
    }
    if (l > r) return Rect(0, 0, 1, 1)
    return clamp(Rect((l - half).toInt(), (t - half).toInt(), (r + half).toInt(), (b + half).toInt()))
  }

  private fun clamp(rect: Rect): Rect {
    rect.intersect(0, 0, max(width, 1), max(height, 1))
    if (rect.isEmpty) rect.set(0, 0, 1, 1)
    return rect
  }

  private inner class Helper : ExploreByTouchHelper(this@RabaTouchView) {
    override fun getVirtualViewAt(x: Float, y: Float): Int {
      val i = hit(x, y)
      return if (i < 0) INVALID_ID else i
    }

    override fun getVisibleVirtualViews(virtualViewIds: MutableList<Int>) {
      nodes.indices.forEach { virtualViewIds.add(it) }
    }

    override fun onPopulateNodeForVirtualView(virtualViewId: Int, node: AccessibilityNodeInfoCompat) {
      val n = nodes.getOrNull(virtualViewId)
      node.contentDescription = n?.label ?: ""
      @Suppress("DEPRECATION")
      node.setBoundsInParent(if (n == null) Rect(0, 0, 1, 1) else bounds(n))
    }

    // TalkBack moved its focus to a part, by touch or by swipe: JS shows it.
    override fun onPopulateEventForVirtualView(virtualViewId: Int, event: AccessibilityEvent) {
      val n = nodes.getOrNull(virtualViewId)
      event.contentDescription = n?.label ?: ""
      if (n != null && event.eventType == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED) {
        onFocusNode(mapOf("id" to n.id))
      }
      if (event.eventType == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED) {
        onFocusNode(mapOf("id" to ""))
      }
    }

    // Parts are only read, never activated.
    override fun onPerformActionForVirtualView(virtualViewId: Int, action: Int, arguments: Bundle?): Boolean = false
  }
}
