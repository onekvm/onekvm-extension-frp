# OpenEmbedded layer

This layer packages the frp extension for OneKVM. The integrating distro must
set `ONEKVM_COMPONENT_SRCREV`; the frp revision remains independently pinned
by the recipe. The layer supports `wrynose` and depends on `onekvm`.

The pinned upstream runtime is 0.71.1. Its version is independent of the
extension package version.
After changing the upstream revision, regenerate the module and license
metadata with `bitbake -c update_modules frpc`.
