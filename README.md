# OneKVM frp Client Extension

English | [简体中文](README.zh-CN.md)

Expose OneKVM through a self-hosted [frp](https://github.com/fatedier/frp) server
without adding `frpc` to the base image. This repository only contains the
lifecycle controller and settings page. OpenEmbedded in `onekvm-distro` packages
the upstream `frpc` binary.

> **Build note:** Release packages are built by the OpenEmbedded recipes in
> `onekvm-distro`; this repository does not provide a standalone release build.

## Features

- Connects outbound to a remote `frps` instance
- Default proxy publishes local HTTPS (`127.0.0.1:443`) to a remote TCP port
- Supports TCP, UDP, HTTP, and HTTPS proxies
- Token is written to a private file; it is never passed on the command line

This extension is a client only. Run `frps` on a VPS that has a public IP.

## Install and enable

```sh
onekvm-plugin-manager enable frp
onekvm-plugin-manager disable frp
```

## License

GNU General Public License v3.0, see [`LICENSE`](LICENSE). Upstream `frpc`
keeps its own Apache-2.0 license.
