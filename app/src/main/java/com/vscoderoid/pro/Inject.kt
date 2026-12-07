package com.vscoderoid.pro

import org.json.JSONObject

/** CSS injected into the VS Code workbench page (the one IDE page; no second UI is created). */
object Inject {
    private const val CSS = """
.monaco-workbench .part.statusbar{overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:none;touch-action:pan-x;-webkit-overflow-scrolling:touch}
.monaco-workbench .part.statusbar::-webkit-scrollbar{display:none;width:0;height:0}
.monaco-workbench .part.statusbar,.monaco-workbench .part.statusbar *{touch-action:pan-x!important}
.monaco-workbench .part.statusbar .items-container{flex-wrap:nowrap!important;flex:0 0 auto!important;width:auto!important}
.monaco-workbench .part.statusbar .right-items{margin-left:auto!important}
.monaco-workbench .part.statusbar .statusbar-item{flex:0 0 auto!important;white-space:nowrap!important;max-width:none!important}
.monaco-workbench .part.statusbar .statusbar-item>a,.monaco-workbench .part.statusbar .statusbar-item .statusbar-item-label{overflow:visible!important;text-overflow:clip!important;max-width:none!important}
"""


    /**
     * VS Code's own touch "Gesture" handler preventDefault()s touches and kills native scrolling, so the status bar never moved.
     * Touches that start in the status bar are kept away from it (capture phase on window): the browser pans/flings natively
     * and taps still produce normal clicks. (Reproduced and verified with touch events in headless Chromium on a mock page.)
     */
    private const val SWIPE_JS = "(function(){if(window.__vscSbSwipe)return;window.__vscSbSwipe=true;" +
        "function inBar(e){var t=e.target;return !!(t&&t.closest&&t.closest('.part.statusbar'));}" +
        "['touchstart','touchmove','touchend','touchcancel'].forEach(function(n){" +
        "window.addEventListener(n,function(e){if(inBar(e))e.stopImmediatePropagation();},{capture:true,passive:true});});})();"

    /** Status bar becomes swipeable left/right so every item is reachable without making it taller. */
    val JS: String = "(function(){if(document.getElementById('vsc-mobile-css'))return;" +
        "var s=document.createElement('style');s.id='vsc-mobile-css';s.textContent=" + JSONObject.quote(":root{--sbh:${Config.STATUSBAR_PX}px}" + CSS) +
        ";document.head.appendChild(s);})();" + SWIPE_JS
}
