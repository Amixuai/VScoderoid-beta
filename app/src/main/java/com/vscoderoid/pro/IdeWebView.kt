package com.vscoderoid.pro

import android.content.Context
import android.os.SystemClock
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.webkit.WebView

/** Sticky Ctrl/Alt/Shift state shared by the on-screen key bar and the soft keyboard. */
class Mods {
    @Volatile var bits = 0
    fun has(m: Int) = (bits and m) != 0
    fun toggle(m: Int) { bits = bits xor m }
    fun consume(): Int { val b = bits; bits = 0; return b }
}

/** WebView that can inject real key events (with modifiers) into the one VS Code workbench. No JS bridge is used. */
class IdeWebView(ctx: Context) : WebView(ctx) {
    val mods = Mods()
    var onModsChanged: () -> Unit = {}
    private val kcm: KeyCharacterMap = KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD)

    private fun full(bits: Int): Int {
        var m = bits
        if (bits and KeyEvent.META_CTRL_ON != 0) m = m or KeyEvent.META_CTRL_LEFT_ON
        if (bits and KeyEvent.META_ALT_ON != 0) m = m or KeyEvent.META_ALT_LEFT_ON
        if (bits and KeyEvent.META_SHIFT_ON != 0) m = m or KeyEvent.META_SHIFT_LEFT_ON
        return m
    }

    fun press(code: Int) {
        val meta = full(mods.consume()); onModsChanged()
        val t = SystemClock.uptimeMillis()
        dispatchKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0, meta))
        dispatchKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0, meta))
    }

    /** Types one character as real key events; sticky modifiers are applied and then cleared. */
    fun typeChar(c: Char): Boolean {
        val events = kcm.getEvents(charArrayOf(c)) ?: return false
        val extra = full(mods.consume()); onModsChanged()
        for (e in events) {
            dispatchKeyEvent(KeyEvent(e.downTime, e.eventTime, e.action, e.keyCode, e.repeatCount, e.metaState or extra))
        }
        return true
    }

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        val base = super.onCreateInputConnection(outAttrs) ?: return null
        return object : InputConnectionWrapper(base, true) {
            override fun commitText(text: CharSequence, newCursorPosition: Int): Boolean {
                if (mods.bits != 0 && text.length == 1 && typeChar(text[0])) return true
                return super.commitText(text, newCursorPosition)
            }
        }
    }
}
