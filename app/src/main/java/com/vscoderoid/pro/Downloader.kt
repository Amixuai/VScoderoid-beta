package com.vscoderoid.pro

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

object Downloader {
    fun fetchText(url: String): String {
        var last: Exception? = null
        repeat(3) { attempt ->
            try {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 20000; c.readTimeout = 30000
                if (c.responseCode !in 200..299) throw IOException("HTTP ${c.responseCode} for $url")
                return c.inputStream.bufferedReader().use { it.readText() }
            } catch (e: Exception) { last = e; Thread.sleep(1000L * (attempt + 1)) }
        }
        throw IOException("Cannot fetch $url: ${last?.message}", last)
    }

    /** Resumable download with retries; if [sha] is given the file is only accepted when it matches. */
    fun download(url: String, dest: File, sha: String?, onProgress: (Long, Long) -> Unit) {
        if (dest.exists() && sha != null && FileUtil.sha256(dest).equals(sha, true)) return
        val part = File(dest.path + ".part")
        var last: Exception? = null
        repeat(4) { attempt ->
            try {
                fetchInto(url, part, onProgress)
                if (sha != null) {
                    val got = FileUtil.sha256(part)
                    if (!got.equals(sha, true)) {
                        part.delete()
                        throw IOException("Checksum mismatch for ${dest.name}: expected $sha, got $got")
                    }
                }
                if (dest.exists()) dest.delete()
                if (!part.renameTo(dest)) throw IOException("Could not finalize ${dest.name}")
                return
            } catch (e: Exception) { last = e; Thread.sleep(1500L * (attempt + 1)) }
        }
        throw IOException("Download failed after 4 attempts (${dest.name}): ${last?.message}", last)
    }

    private fun fetchInto(url: String, part: File, onProgress: (Long, Long) -> Unit) {
        val existing = if (part.exists()) part.length() else 0L
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 20000; c.readTimeout = 30000; c.instanceFollowRedirects = true
        if (existing > 0) c.setRequestProperty("Range", "bytes=$existing-")
        c.connect()
        val code = c.responseCode
        if (code == 416) return                       // part already complete; checksum decides
        if (code !in 200..299) throw IOException("HTTP $code for $url")
        val append = code == 206
        val base = if (append) existing else 0L
        val len = c.contentLengthLong
        val total = if (len > 0) base + len else -1L
        FileOutputStream(part, append).use { out ->
            c.inputStream.use { ins ->
                val buf = ByteArray(1 shl 16)
                var done = base
                while (true) {
                    val n = ins.read(buf); if (n < 0) break
                    out.write(buf, 0, n); done += n
                    onProgress(done, total)
                }
            }
        }
    }
}
