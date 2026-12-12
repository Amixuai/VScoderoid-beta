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


    /**
     * Terminal: VS Code's touch Gesture handler preventDefault()s the touch and focuses the hidden terminal textarea on touchend, so a
     * vertical swipe neither scrolls nor stays keyboard-free (same cause as the status bar). Touches that start in the terminal are kept
     * away from that handler (capture phase); a vertical drag becomes wheel events and never focuses the terminal; a real tap focuses the
     * terminal itself, so the keyboard opens only on an intentional tap. (Verified on a mock page in headless Chromium; the real VS Code
     * terminal on the phone has to confirm it.)
     */
    private const val TERM_TOUCH_JS = """(function(){if(window.__vscTermTouch)return;window.__vscTermTouch=true;var st=null,lastScroll=0;
function inTerm(e){var t=e.target;return !!(t&&t.closest&&t.closest('.terminal-wrapper,.xterm'));}
window.addEventListener('touchstart',function(e){if(!inTerm(e)||e.touches.length!==1){st=null;return;}e.stopImmediatePropagation();var t=e.touches[0];st={y:t.clientY,x:t.clientX,sy:t.clientY,moved:false,el:e.target};},{capture:true,passive:true});
window.addEventListener('touchmove',function(e){if(!st)return;e.stopImmediatePropagation();var t=e.touches[0],dy=t.clientY-st.y;st.y=t.clientY;
if(!st.moved&&Math.abs(t.clientY-st.sy)<8&&Math.abs(t.clientX-st.x)<8)return;st.moved=true;lastScroll=Date.now();if(e.cancelable)e.preventDefault();
var tg=document.elementFromPoint(t.clientX,t.clientY)||st.el;tg.dispatchEvent(new WheelEvent('wheel',{deltaY:-dy,deltaMode:0,clientX:t.clientX,clientY:t.clientY,bubbles:true,cancelable:true}));},{capture:true,passive:false});
window.addEventListener('touchend',function(e){if(!st)return;e.stopImmediatePropagation();var s0=st;st=null;if(s0.moved){if(e.cancelable)e.preventDefault();lastScroll=Date.now();return;}
var w=s0.el.closest&&s0.el.closest('.terminal-wrapper'),ta=w&&w.querySelector('.xterm-helper-textarea');if(ta)setTimeout(function(){if(document.activeElement!==ta)ta.focus();},0);},{capture:true,passive:false});
window.addEventListener('touchcancel',function(){st=null;},{capture:true,passive:true});
document.addEventListener('focusin',function(e){if(Date.now()-lastScroll<500&&e.target&&e.target.classList&&e.target.classList.contains('xterm-helper-textarea'))e.target.blur();},true);
})();"""

    /** Status bar becomes swipeable left/right so every item is reachable without making it taller. */
    val JS: String = "(function(){if(document.getElementById('vsc-mobile-css'))return;" +
        "var s=document.createElement('style');s.id='vsc-mobile-css';s.textContent=" + JSONObject.quote(":root{--sbh:${Config.STATUSBAR_PX}px}" + CSS) +
        ";document.head.appendChild(s);})();" + SWIPE_JS + TERM_TOUCH_JS
}
