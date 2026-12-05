package com.vscoderoid.pro

import android.content.Context
import android.os.Build
import android.system.Os
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Properties

/**
 * Automatic installer: Debian rootfs -> config -> base packages -> Node.js (IDE runtime) -> Code-OSS engine.
 * Every step is idempotent, state is persisted, downloads are checksum-verified, any failure stops the run.
 */
class SetupManager(private val ctx: Context, private val paths: Paths, private val proot: ProotRunner) {

    enum class Step(val label: String) {
        DEVICE("Checking device"),
        ROOTFS_DOWNLOAD("Downloading Debian 13 (arm64)"),
        ROOTFS_EXTRACT("Extracting Debian"),
        ROOTFS_CONFIG("Configuring Debian"),
        BASE_PACKAGES("Installing base packages"),
        NODE("Installing Node.js (IDE runtime)"),
        ENGINE("Installing Code-OSS engine")
    }

    data class Progress(
        val step: Step?, val message: String, val fraction: Float,
        val error: String? = null, val done: Boolean = false
    )

    private val log = Logger(File(paths.logs, "setup.log"))
    private val props = Properties().apply {
        if (paths.stateFile.exists()) paths.stateFile.inputStream().use { load(it) }
    }

    private fun flag(s: Step) = props.getProperty(s.name) == "done"
    private fun save() {
        val tmp = File(paths.stateFile.path + ".new")
        tmp.outputStream().use { props.store(it, "vscoderoid setup state") }
        tmp.renameTo(paths.stateFile)
    }
    private fun mark(s: Step) { props.setProperty(s.name, "done"); save() }
    private fun clearFrom(s: Step) { Step.values().filter { it.ordinal >= s.ordinal }.forEach { props.remove(it.name) }; save() }

    private val rootfsArchive get() = File(paths.downloads, Config.ROOTFS_ARCHIVE)
    private fun rootfsOk() = paths.inRootfs("usr/bin/bash").exists()

    private fun isDone(s: Step): Boolean = when (s) {
        Step.DEVICE -> false
        Step.ROOTFS_DOWNLOAD -> (flag(Step.ROOTFS_EXTRACT) && rootfsOk()) || (flag(s) && rootfsArchive.exists())
        Step.ROOTFS_EXTRACT -> flag(s) && rootfsOk()
        Step.ROOTFS_CONFIG -> flag(s) && paths.inRootfs("etc/resolv.conf").exists()
        Step.BASE_PACKAGES -> flag(s) && paths.inRootfs("usr/bin/git").exists()
        Step.NODE -> flag(s) && paths.inRootfs("${Config.NODE_DIR}/bin/node").exists()
        Step.ENGINE -> flag(s) && paths.inRootfs("${Config.ENGINE_DIR}/out/server-main.js").exists()
    }

    fun isComplete(): Boolean = Step.values().filter { it != Step.DEVICE }.all { isDone(it) }

    /** Returns true on success. Failures are reported through [onProgress] with error set. */
    fun run(onProgress: (Progress) -> Unit): Boolean {
        var current: Step? = null
        try {
            for (s in Step.values()) {
                current = s
                if (isDone(s)) continue
                log.i("STEP ${s.name} start")
                onProgress(Progress(s, s.label, 0f))
                if (s != Step.DEVICE) clearFrom(s)
                execute(s) { msg, frac -> onProgress(Progress(s, msg, frac)) }
                if (s != Step.DEVICE) mark(s)
                log.i("STEP ${s.name} done")
            }
            onProgress(Progress(null, "Ready", 1f, done = true))
            return true
        } catch (e: Exception) {
            log.i("FAILED at $current: ${e.stackTraceToString()}")
            onProgress(Progress(current, current?.label ?: "Setup", 0f, error = "${current?.label}: ${e.message ?: e}"))
            return false
        }
    }

    private fun execute(s: Step, report: (String, Float) -> Unit) {
        when (s) {
            Step.DEVICE -> checkDevice()
            Step.ROOTFS_DOWNLOAD -> {
                val shaText = Downloader.fetchText(Config.ROOTFS_BASE + Config.ROOTFS_ARCHIVE + ".sha256")
                val sha = shaText.trim().split(Regex("\\s+"))[0]
                if (!Regex("[0-9a-fA-F]{64}").matches(sha)) throw IOException("Invalid checksum file for rootfs")
                Downloader.download(Config.ROOTFS_BASE + Config.ROOTFS_ARCHIVE, rootfsArchive, sha) { d, t ->
                    report("Downloading Debian ${mb(d)}${if (t > 0) " / ${mb(t)}" else ""}", if (t > 0) d.toFloat() / t else 0f)
                }
            }
            Step.ROOTFS_EXTRACT -> {
                FileUtil.deleteTree(paths.rootfsTmp)
                FileUtil.deleteTree(paths.rootfs)
                TarExtractor.extract(rootfsArchive, paths.rootfsTmp, 0) { report("Extracting Debian", it) }
                if (!File(paths.rootfsTmp, "usr/bin/bash").exists())
                    throw IOException("Extraction validation failed: /usr/bin/bash missing")
                if (!paths.rootfsTmp.renameTo(paths.rootfs)) throw IOException("Could not move rootfs into place")
                rootfsArchive.delete()
            }
            Step.ROOTFS_CONFIG -> configureRootfs()
            Step.BASE_PACKAGES -> {
                Scripts.install(ctx, paths)
                var tail = ""
                val code = proot.run("bash ${Config.SCRIPTS_DIR}/setup-base.sh", log) { line ->
                    tail = line.take(80); report("apt: $tail", 0.5f)
                }
                if (code != 0) throw IOException("apt setup failed (exit $code). See logs/setup.log")
                if (!paths.inRootfs("usr/bin/git").exists()) throw IOException("git not installed after apt step")
            }
            Step.NODE -> installNode(report)
            Step.ENGINE -> installEngine(report)
        }
    }

    private fun mb(b: Long) = "${b / (1024 * 1024)} MB"

    private fun checkDevice() {
        if (!Build.SUPPORTED_ABIS.contains("arm64-v8a")) throw IOException("This device is not arm64-v8a")
        for (f in listOf("libproot.so", "libproot-loader.so", "libtalloc.so"))
            if (!File(paths.nativeDir, f).exists()) throw IOException("$f missing from the APK")
        if (paths.root.usableSpace < Config.MIN_FREE_BYTES)
            throw IOException("Need at least 4 GB free internal storage")
    }

    private fun configureRootfs() {
        fun write(rel: String, text: String) {
            val f = paths.inRootfs(rel)
            f.parentFile?.mkdirs()
            java.nio.file.Files.deleteIfExists(f.toPath())
            f.writeText(text)
        }
        write("etc/resolv.conf", "nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
        write("etc/hosts", "127.0.0.1 localhost\n::1 localhost\n")
        for (d in listOf("root/.vscoderoid", "workspace", "opt/vscoderoid", Config.SCRIPTS_DIR)) paths.inRootfs(d).mkdirs()
        paths.inRootfs("tmp").mkdirs()
        try { Os.chmod(paths.inRootfs("tmp").path, 1023) } catch (_: Exception) {} // 1777
        Scripts.install(ctx, paths)
    }

    private fun installNode(report: (String, Float) -> Unit) {
        val sums = Downloader.fetchText(Config.NODE_BASE + "SHASUMS256.txt")
        val line = sums.lineSequence().firstOrNull { it.trim().endsWith("  " + Config.NODE_ARCHIVE) }
            ?: throw IOException("No checksum for ${Config.NODE_ARCHIVE}")
        val sha = line.trim().split(Regex("\\s+"))[0]
        val archive = File(paths.downloads, Config.NODE_ARCHIVE)
        Downloader.download(Config.NODE_BASE + Config.NODE_ARCHIVE, archive, sha) { d, t ->
            report("Downloading Node.js ${mb(d)}", if (t > 0) d.toFloat() / t else 0f)
        }
        val tmp = paths.inRootfs(Config.NODE_DIR + ".partial")
        FileUtil.deleteTree(tmp); FileUtil.deleteTree(paths.inRootfs(Config.NODE_DIR))
        TarExtractor.extract(archive, tmp, 1) { report("Extracting Node.js", it) }
        if (!tmp.renameTo(paths.inRootfs(Config.NODE_DIR))) throw IOException("Could not move Node.js into place")
        archive.delete()
        val out = StringBuilder()
        val code = proot.run("${Config.NODE_DIR}/bin/node --version", log) { out.append(it) }
        if (code != 0 || out.toString().trim() != "v${Config.NODE_VERSION}")
            throw IOException("Node.js validation failed (exit $code, output '${out.toString().trim()}')")
    }

    private fun installEngine(report: (String, Float) -> Unit) {
        val m = JSONObject(ctx.assets.open("engine.json").bufferedReader().use { it.readText() })
        val url = m.optString("url"); val sha = m.optString("sha256"); val strip = m.optInt("strip", 1)
        if (url.isBlank() || sha.isBlank())
            throw IllegalStateException("Code-OSS engine package is not configured (assets/engine.json is empty). " +
                "It is produced by the engine build workflow.")
        val archive = File(paths.downloads, "engine.tar.xz")
        Downloader.download(url, archive, sha) { d, t ->
            report("Downloading engine ${mb(d)}", if (t > 0) d.toFloat() / t else 0f)
        }
        val tmp = paths.inRootfs(Config.ENGINE_DIR + ".partial")
        FileUtil.deleteTree(tmp); FileUtil.deleteTree(paths.inRootfs(Config.ENGINE_DIR))
        TarExtractor.extract(archive, tmp, strip) { report("Extracting engine", it) }
        if (!File(tmp, "out/server-main.js").exists()) throw IOException("Engine validation failed: out/server-main.js missing")
        if (!tmp.renameTo(paths.inRootfs(Config.ENGINE_DIR))) throw IOException("Could not move engine into place")
        archive.delete()
    }
}
