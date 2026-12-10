package pos.allinone.app

// FIX14: Android 15 (targetSdk 35) draws apps edge-to-edge. The POS keeps clear of the status bar, the gesture /
// navigation bar and a camera cutout by padding the page; a TV has no bars and gets no padding.
object InsetsLogic {
    data class Edges(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        companion object { val NONE = Edges(0, 0, 0, 0) }
    }

    fun padding(bars: Edges, cutout: Edges, isTv: Boolean): Edges =
        if (isTv) Edges.NONE
        else Edges(
            maxOf(0, bars.left, cutout.left),
            maxOf(0, bars.top, cutout.top),
            maxOf(0, bars.right, cutout.right),
            maxOf(0, bars.bottom, cutout.bottom)
        )
}
