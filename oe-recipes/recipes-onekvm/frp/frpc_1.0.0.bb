SUMMARY = "frp client"
DESCRIPTION = "frpc opens an outbound tunnel to a remote frps instance."
HOMEPAGE = "https://github.com/fatedier/frp"
SECTION = "networking"
LICENSE = "Apache-2.0"
LIC_FILES_CHKSUM = "file://src/${GO_IMPORT}/LICENSE;md5=fa818a259cbed7ce8bc2a22d35a464fc"
PR = "r3"

GO_IMPORT = "github.com/fatedier/frp"
GO_INSTALL = "${GO_IMPORT}/cmd/frpc"
GO_LINKSHARED = ""

# Kept out of onekvm-extension-frp so a debug worktree does not delete this fetch.
SRC_URI = "git://github.com/fatedier/frp.git;protocol=https;nobranch=1;destsuffix=${GO_SRCURI_DESTSUFFIX}"
SRCREV = "4a23aa181c1d7e28eecaa8216024ed753b9d27c8"

include frpc-go-mods.inc
include frpc-licenses.inc

inherit go-mod go-mod-update-modules

CGO_ENABLED = "0"
GOBUILDFLAGS:remove = "-buildmode=pie"
GOBUILDFLAGS:append = " -tags noweb,frpc"
GOWORK = "off"
GOTOOLCHAIN = "local"
export GOWORK
export GOTOOLCHAIN

do_install() {
    install -d ${D}${bindir}
    install -m 0755 ${B}/${GO_BUILD_BINDIR}/frpc ${D}${bindir}/frpc
}

FILES:${PN} = "${bindir}/frpc"
RREPLACES:${PN} += "onekvm-extension-frp-runtime (<= 1.0.0-r0)"
RCONFLICTS:${PN} += "onekvm-extension-frp-runtime (<= 1.0.0-r0)"
INSANE_SKIP:${PN} += "already-stripped"
