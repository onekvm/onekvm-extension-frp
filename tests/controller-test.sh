#!/bin/sh
set -eu

binary=$1
test_root=${TMPDIR:-/tmp}/onekvm-frp-controller-$$
trap 'rm -rf "$test_root"' EXIT HUP INT TERM
mkdir -p "$test_root/config" "$test_root/data" "$test_root/sockets"
printf '%s\n' '{"service_enabled":true,"server_addr":"","server_port":7000,"token":"","transport":"tcp","tls_enable":true,"proxies_json":"[{\"name\":\"onekvm-https\",\"type\":\"tcp\",\"local_ip\":\"127.0.0.1\",\"local_port\":443,\"remote_port\":8443}]"}' >"$test_root/config/config.json"

run_controller() {
    ONEKVM_EXTENSION_CONFIG="$test_root/config" \
    ONEKVM_EXTENSION_DATA="$test_root/data" \
    ONEKVM_EXTENSION_SOCKET="$test_root/sockets" \
        "$binary" --controller
}

enable_output=$(printf '%s' '{"event":"enable","extension_id":"frp","enabled":true}' | run_controller)
printf '%s' "$enable_output" | grep -q '"type":"remove_all"'

printf '%s\n' '{"service_enabled":true,"server_addr":"frps.example.com","server_port":7000,"token":"secret","transport":"tcp","tls_enable":true,"proxies_json":"[{\"name\":\"onekvm-https\",\"type\":\"tcp\",\"local_ip\":\"127.0.0.1\",\"local_port\":443,\"remote_port\":8443}]"}' >"$test_root/config/config.json"
enable_output=$(printf '%s' '{"event":"enable","extension_id":"frp","enabled":true}' | run_controller)
printf '%s' "$enable_output" | grep -q '"type":"ensure"'
printf '%s' "$enable_output" | grep -q '"name":"frpc"'

change_output=$(printf '%s' '{"event":"config_changed","extension_id":"frp","enabled":true}' | run_controller)
printf '%s' "$change_output" | grep -q '"type":"remove_all"'
printf '%s' "$change_output" | grep -q '"type":"ensure"'

disable_output=$(printf '%s' '{"event":"disable","extension_id":"frp","enabled":false}' | run_controller)
printf '%s' "$disable_output" | grep -q '"type":"remove_all"'

status_output=$(printf '%s' '{"event":"invoke","extension_id":"frp","enabled":true,"method":"status","request":null}' | run_controller)
printf '%s' "$status_output" | grep -q '"ready":true'
printf '%s' "$status_output" | grep -q '"serverAddr":"frps.example.com"'

if ONEKVM_EXTENSION_CONFIG="$test_root/config" "$binary" --health; then
  echo "configured service reported healthy without a client" >&2
  exit 1
fi

mkdir -p "$test_root/bin"
cp "$binary" "$test_root/bin/onekvm-frp-controller"
cat >"$test_root/bin/frpc" <<'EOF'
#!/bin/sh
printf '%s\n' "$@" >"$ONEKVM_EXTENSION_DATA/frpc-arguments"
EOF
chmod 0755 "$test_root/bin/frpc"
ONEKVM_EXTENSION_CONFIG="$test_root/config" \
ONEKVM_EXTENSION_DATA="$test_root/data" \
ONEKVM_EXTENSION_SOCKET="$test_root/sockets" \
ONEKVM_FRPC="$test_root/bin/frpc" \
    "$test_root/bin/onekvm-frp-controller" --run
grep -Fxq -- "-c" "$test_root/data/frpc-arguments"
grep -q 'serverAddr = "frps.example.com"' "$test_root/sockets/generated/frpc.toml"
grep -q 'tokenSource' "$test_root/sockets/generated/frpc.toml"
config_output=$(printf '%s' '{"event":"invoke","extension_id":"frp","enabled":true,"method":"config","request":null}' | run_controller)
printf '%s' "$config_output" | grep -q '"filename":"frpc.toml"'
printf '%s' "$config_output" | grep -q 'serverAddr = \\"frps.example.com\\"'
printf '%s\n' '{"service_enabled":true,"server_addr":"frps.example.com","server_port":7000,"token":"secret","transport":"tcp","tls_enable":true,"proxies_json":"[]","use_custom_config":true,"custom_config":"serverAddr = \"custom.example\"\nserverPort = 7000\n"}' >"$test_root/config/config.json"
ONEKVM_EXTENSION_CONFIG="$test_root/config" \
ONEKVM_EXTENSION_DATA="$test_root/data" \
ONEKVM_EXTENSION_SOCKET="$test_root/sockets" \
ONEKVM_FRPC="$test_root/bin/frpc" \
    "$test_root/bin/onekvm-frp-controller" --run
grep -q 'serverAddr = "custom.example"' "$test_root/sockets/generated/frpc.toml"
grep -Fxq 'secret' "$test_root/sockets/generated/token"
[ "$(stat -c '%a' "$test_root/sockets/generated/frpc.toml")" = 600 ]
[ "$(stat -c '%a' "$test_root/sockets/generated/token")" = 600 ]
[ ! -e "$test_root/data/frpc.toml" ]
