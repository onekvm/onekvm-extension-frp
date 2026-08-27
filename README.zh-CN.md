# OneKVM frp 客户端扩展

[English](README.md) | 简体中文

通过自建 [frp](https://github.com/fatedier/frp) 服务端暴露 OneKVM，而不把
`frpc` 放进基础镜像。本仓库只包含生命周期控制器和设置页面；上游 `frpc`
由 `onekvm-distro` 的 OpenEmbedded 配方打包。

> **构建说明：** 正式软件包由 `onekvm-distro` 中的 OE 配方构建；本仓库不提供
> 独立的正式构建流程。

## 功能

- 只发起出站连接，连到远端 `frps`
- 默认把本机 HTTPS（`127.0.0.1:443`）转到远端 TCP 端口
- 支持 TCP、UDP、HTTP、HTTPS 代理
- 认证令牌写入私有文件，不会出现在进程参数里

本扩展只做客户端。请把 `frps` 跑在有公网 IP 的 VPS 上。

## 安装与启用

```sh
onekvm-plugin-manager enable frp
onekvm-plugin-manager disable frp
```

## 许可证

GNU General Public License v3.0，见 [`LICENSE`](LICENSE)。随包提供的
`frpc` 继续使用上游 Apache-2.0 许可证。
