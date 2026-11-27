package expo.modules.rabatouch

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RabaTouchModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RabaTouch")

    View(RabaTouchView::class) {
      Events("onExplore", "onTouching", "onFocusNode")

      Prop("nodes") { view: RabaTouchView, nodes: List<RabaNode> ->
        view.setNodes(nodes)
      }

      // Half the width a finger may miss a line by, in dp.
      Prop("tolerance") { view: RabaTouchView, dp: Double ->
        view.setTolerance(dp)
      }

      Prop("hostLabel") { view: RabaTouchView, label: String ->
        view.setHostLabel(label)
      }
    }
  }
}
