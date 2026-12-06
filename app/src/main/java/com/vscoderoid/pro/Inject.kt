package com.vscoderoid.pro

import org.json.JSONObject

/** CSS injected into the VS Code workbench page (the one IDE page; no second UI is created). */
object Inject {
    private const val CSS = """
.monaco-workbench .part.statusbar{overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:none;touch-action:pan-x;-webkit-overflow-scrolling:touch}
.monaco-workbench .part.statusbar::-webkit-scrollbar{display:none;width:0;height:0}
.monaco-workbench .part.statusbar>.items-container{display:flex!important;width:max-content!important;min-width:100%!important;flex-wrap:nowrap!important}
.monaco-workbench .part.statusbar .left-items,.monaco-workbench .part.statusbar .right-items{flex:0 0 auto!important;overflow:visible!important}
.monaco-workbench .part.statusbar .statusbar-item{flex:0 0 auto!important;white-space:nowrap!important;max-width:none!important}
.monaco-workbench .part.statusbar .statusbar-item>a,.monaco-workbench .part.statusbar .statusbar-item .statusbar-item-label{overflow:visible!important;text-overflow:clip!important;max-width:none!important}
"""

    /** Status bar becomes swipeable left/right so every item is reachable without making it taller. */
    val JS: String = "(function(){if(document.getElementById('vsc-mobile-css'))return;" +
        "var s=document.createElement('style');s.id='vsc-mobile-css';s.textContent=" + JSONObject.quote(CSS) +
        ";document.head.appendChild(s);})();"
}
