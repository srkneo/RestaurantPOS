package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Test

// FIX14: the page is padded by the status bar, the gesture bar and a side cutout; never on a TV.
class InsetsLogicTest {
    private val none = InsetsLogic.Edges.NONE

    @Test
    fun phoneGetsStatusAndGestureBarPadding() {
        assertEquals(InsetsLogic.Edges(0, 63, 0, 48), InsetsLogic.padding(InsetsLogic.Edges(0, 63, 0, 48), none, false))
    }

    @Test
    fun sideCutoutInLandscapeIsKeptClear() {
        assertEquals(InsetsLogic.Edges(90, 0, 0, 48), InsetsLogic.padding(InsetsLogic.Edges(0, 0, 0, 48), InsetsLogic.Edges(90, 0, 0, 0), false))
        assertEquals(InsetsLogic.Edges(0, 80, 0, 0), InsetsLogic.padding(InsetsLogic.Edges(0, 63, 0, 0), InsetsLogic.Edges(0, 80, 0, 0), false))
    }

    @Test
    fun noBarsMeansNoPaddingAndTvNeverPads() {
        assertEquals(none, InsetsLogic.padding(none, none, false))
        assertEquals(none, InsetsLogic.padding(InsetsLogic.Edges(0, 63, 0, 48), InsetsLogic.Edges(90, 0, 0, 0), true))
    }

    @Test
    fun negativeValuesNeverShrinkThePage() {
        assertEquals(none, InsetsLogic.padding(InsetsLogic.Edges(-5, -1, 0, 0), none, false))
    }
}
