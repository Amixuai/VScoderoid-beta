package com.vscoderoid.pro

import android.content.Context
import android.system.Os
import java.io.File

/** Copies the shell scripts from assets into the (private) rootfs. Re-run on every IDE start so app updates apply. */
object Scripts {
    fun install(ctx: Context, paths: Paths) {
        val dir = paths.inRootfs(Config.SCRIPTS_DIR)
        dir.mkdirs()
        for (name in ctx.assets.list("scripts").orEmpty()) {
            val out = File(dir, name)
            ctx.assets.open("scripts/$name").use { ins -> out.outputStream().use { ins.copyTo(it) } }
            Os.chmod(out.path, 493) // 0755
        }
    }
}
