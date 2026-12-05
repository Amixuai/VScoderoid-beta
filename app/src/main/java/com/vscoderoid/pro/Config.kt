package com.vscoderoid.pro

/** Single source of truth for versions/URLs. tools/check-urls.sh parses this file in CI. */
object Config {
    const val ROOTFS_BASE =
        "https://raw.githubusercontent.com/debuerreotype/docker-debian-artifacts/dist-arm64v8/trixie/slim/"
    const val ROOTFS_ARCHIVE = "rootfs.tar.xz"
    const val IDE_PORT = 8765
    const val DEFAULT_WORKSPACE = "/storage/emulated/0/.VScoderoid-pro"
    const val ENGINE_DIR = "/opt/vscoderoid/engine"
    const val SCRIPTS_DIR = "/opt/vscoderoid/scripts"
    const val MIN_FREE_BYTES = 4L * 1024 * 1024 * 1024
}
