package com.vscoderoid.pro

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import java.io.File

/** Public user workspace (projects). Default /storage/emulated/0/.VScoderoid-pro with a .nomedia marker file. */
class WorkspaceStore(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("workspace", Context.MODE_PRIVATE)

    var path: String
        get() = prefs.getString("path", Config.DEFAULT_WORKSPACE) ?: Config.DEFAULT_WORKSPACE
        set(v) { prefs.edit().putString("path", v).apply() }

    fun ensure(): Result<File> = runCatching {
        val dir = File(path)
        if (!dir.isDirectory && !dir.mkdirs()) error("Cannot create workspace folder: $path")
        if (path == Config.DEFAULT_WORKSPACE) {
            val marker = File(dir, ".nomedia")      // marker FILE inside the folder, not a folder
            if (!marker.exists()) marker.createNewFile()
        }
        dir
    }

    companion object {
        /** Converts a SAF tree URI to a real path (valid because the app holds All-files access). */
        fun uriToPath(uri: Uri): String? {
            val id = DocumentsContract.getTreeDocumentId(uri)
            val parts = id.split(":", limit = 2)
            val vol = parts[0]
            val rel = parts.getOrElse(1) { "" }
            val base = if (vol == "primary") "/storage/emulated/0" else "/storage/$vol"
            val full = if (rel.isEmpty()) base else "$base/$rel"
            return if (File(full).isDirectory) full else null
        }
    }
}
