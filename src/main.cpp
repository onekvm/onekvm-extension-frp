#include <json-c/json.h>

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cerrno>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>
#include <string_view>
#include <vector>

namespace {

constexpr std::string_view kExtensionID = "frp";
constexpr std::string_view kDefaultProxies =
    "[{\"name\":\"onekvm-https\",\"type\":\"tcp\",\"local_ip\":\"127.0.0.1\","
    "\"local_port\":443,\"remote_port\":8443}]";

struct Proxy {
  std::string name;
  std::string type = "tcp";
  std::string local_ip = "127.0.0.1";
  int local_port = 443;
  int remote_port = 0;
  std::string custom_domains;
};

struct Settings {
  bool service_enabled = true;
  std::string server_addr;
  int server_port = 7000;
  std::string token;
  std::string transport = "tcp";
  bool tls_enable = true;
  std::string proxies_json = std::string(kDefaultProxies);
  std::vector<Proxy> proxies;
  bool use_custom_config = false;
  std::string custom_config;
};

std::string EnvironmentPath(const char *name, std::string_view fallback) {
  const char *value = std::getenv(name);
  return value != nullptr && *value != '\0' ? value : std::string(fallback);
}

std::string ConfigPath() {
  return EnvironmentPath("ONEKVM_EXTENSION_CONFIG",
                         "/run/onekvm/extensions/frp") +
         "/config.json";
}

std::string GeneratedConfigDirectory() {
  const auto sockets = EnvironmentPath("ONEKVM_EXTENSION_SOCKET", "");
  if (!sockets.empty())
    return sockets + "/generated";
  return EnvironmentPath("ONEKVM_EXTENSION_DATA",
                         "/data/onekvm/extensions/frp");
}

bool ReadFile(const std::string &path, bool allow_missing, std::string &data,
              std::string &error) {
  std::ifstream input(path, std::ios::binary);
  if (!input) {
    if (allow_missing && errno == ENOENT)
      return true;
    error = "open " + path + ": " + std::strerror(errno);
    return false;
  }
  data.assign(std::istreambuf_iterator<char>(input),
              std::istreambuf_iterator<char>());
  if (data.size() > (1U << 20)) {
    error = path + " exceeds 1 MiB";
    return false;
  }
  return true;
}

json_object *ParseJSON(std::string_view input, std::string &error) {
  json_tokener *tokener = json_tokener_new_ex(32);
  if (tokener == nullptr) {
    error = "allocate JSON parser";
    return nullptr;
  }
  json_tokener_set_flags(tokener, JSON_TOKENER_STRICT);
  json_object *value = json_tokener_parse_ex(
      tokener, input.data(), static_cast<int>(input.size()));
  const auto status = json_tokener_get_error(tokener);
  std::size_t end = json_tokener_get_parse_end(tokener);
  json_tokener_free(tokener);
  while (end < input.size() &&
         std::isspace(static_cast<unsigned char>(input[end])))
    ++end;
  if (status != json_tokener_success || value == nullptr ||
      end != input.size()) {
    if (value != nullptr)
      json_object_put(value);
    error = "invalid JSON";
    return nullptr;
  }
  return value;
}

json_object *ReadCinJSON(std::string &error) {
  json_tokener *tokener = json_tokener_new_ex(32);
  if (tokener == nullptr) {
    error = "allocate JSON parser";
    return nullptr;
  }
  json_tokener_set_flags(tokener, JSON_TOKENER_STRICT);
  char buf[4096];
  json_object *value = nullptr;
  json_tokener_error status = json_tokener_continue;
  while (status == json_tokener_continue) {
    std::cin.read(buf, sizeof(buf));
    const std::streamsize n = std::cin.gcount();
    if (n <= 0)
      break;
    value = json_tokener_parse_ex(tokener, buf, static_cast<int>(n));
    status = json_tokener_get_error(tokener);
  }
  json_tokener_free(tokener);
  if (status != json_tokener_success || value == nullptr) {
    if (value != nullptr)
      json_object_put(value);
    error = "invalid JSON";
    return nullptr;
  }
  return value;
}

bool OptionalString(json_object *root, const char *name, std::string &output) {
  json_object *value = nullptr;
  if (!json_object_object_get_ex(root, name, &value))
    return true;
  if (!json_object_is_type(value, json_type_string))
    return false;
  output = json_object_get_string(value);
  return true;
}

bool OptionalBool(json_object *root, const char *name, bool &output) {
  json_object *value = nullptr;
  if (!json_object_object_get_ex(root, name, &value))
    return true;
  if (!json_object_is_type(value, json_type_boolean))
    return false;
  output = json_object_get_boolean(value) != 0;
  return true;
}

bool OptionalInt(json_object *root, const char *name, int &output) {
  json_object *value = nullptr;
  if (!json_object_object_get_ex(root, name, &value))
    return true;
  if (!json_object_is_type(value, json_type_int))
    return false;
  output = json_object_get_int(value);
  return true;
}

bool ValidName(std::string_view name) {
  if (name.empty() || name.size() > 32)
    return false;
  if (!std::isalnum(static_cast<unsigned char>(name.front())))
    return false;
  for (unsigned char character : name) {
    if (!std::isalnum(character) && character != '-' && character != '_')
      return false;
  }
  return true;
}

bool ValidTransport(std::string_view value) {
  return value == "tcp" || value == "kcp" || value == "quic" ||
         value == "websocket" || value == "wss";
}

bool ValidProxyType(std::string_view value) {
  return value == "tcp" || value == "udp" || value == "http" ||
         value == "https";
}

bool ParseProxies(const std::string &input, std::vector<Proxy> &proxies,
                  std::string &error) {
  proxies.clear();
  json_object *root = ParseJSON(input, error);
  if (root == nullptr)
    return false;
  if (!json_object_is_type(root, json_type_array)) {
    json_object_put(root);
    error = "proxies must be a JSON array";
    return false;
  }
  const std::size_t count = json_object_array_length(root);
  if (count > 16) {
    json_object_put(root);
    error = "at most 16 proxies are allowed";
    return false;
  }
  for (std::size_t index = 0; index < count; ++index) {
    json_object *item = json_object_array_get_idx(root, index);
    Proxy proxy;
    if (item == nullptr || !json_object_is_type(item, json_type_object) ||
        !OptionalString(item, "name", proxy.name) ||
        !OptionalString(item, "type", proxy.type) ||
        !OptionalString(item, "local_ip", proxy.local_ip) ||
        !OptionalInt(item, "local_port", proxy.local_port) ||
        !OptionalInt(item, "remote_port", proxy.remote_port) ||
        !OptionalString(item, "custom_domains", proxy.custom_domains) ||
        !ValidName(proxy.name) || !ValidProxyType(proxy.type) ||
        proxy.local_ip.empty() || proxy.local_ip.size() > 253 ||
        proxy.local_port < 1 || proxy.local_port > 65535 ||
        proxy.remote_port < 0 || proxy.remote_port > 65535 ||
        proxy.custom_domains.size() > 1024) {
      json_object_put(root);
      error = "invalid frp proxy entry";
      return false;
    }
    if ((proxy.type == "tcp" || proxy.type == "udp") && proxy.remote_port < 1) {
      json_object_put(root);
      error = "tcp and udp proxies require remote_port";
      return false;
    }
    if ((proxy.type == "http" || proxy.type == "https") &&
        proxy.custom_domains.empty()) {
      json_object_put(root);
      error = "http and https proxies require custom_domains";
      return false;
    }
    proxies.push_back(std::move(proxy));
  }
  json_object_put(root);
  return true;
}

bool LoadSettings(bool allow_missing, Settings &settings, std::string &error) {
  std::string input;
  if (!ReadFile(ConfigPath(), allow_missing, input, error))
    return false;
  if (input.empty())
    return ParseProxies(settings.proxies_json, settings.proxies, error);
  json_object *root = ParseJSON(input, error);
  if (root == nullptr)
    return false;
  const bool valid =
      json_object_is_type(root, json_type_object) &&
      OptionalBool(root, "service_enabled", settings.service_enabled) &&
      OptionalString(root, "server_addr", settings.server_addr) &&
      OptionalInt(root, "server_port", settings.server_port) &&
      OptionalString(root, "token", settings.token) &&
      OptionalString(root, "transport", settings.transport) &&
      OptionalBool(root, "tls_enable", settings.tls_enable) &&
      OptionalString(root, "proxies_json", settings.proxies_json) &&
      OptionalBool(root, "use_custom_config", settings.use_custom_config) &&
      OptionalString(root, "custom_config", settings.custom_config);
  json_object_put(root);
  if (!valid || settings.server_addr.size() > 253 ||
      settings.server_port < 1 || settings.server_port > 65535 ||
      settings.token.size() > 4096 || !ValidTransport(settings.transport) ||
      settings.proxies_json.size() > 4096 ||
      settings.custom_config.size() > 4096) {
    error = "invalid frp settings";
    return false;
  }
  return ParseProxies(settings.proxies_json, settings.proxies, error);
}

bool Ready(const Settings &settings) {
  if (!settings.service_enabled)
    return false;
  if (settings.use_custom_config)
    return !settings.custom_config.empty();
  return !settings.server_addr.empty() && !settings.token.empty() &&
         !settings.proxies.empty();
}

std::string Executable(std::string_view name) {
  if (name == "frpc")
    return EnvironmentPath("ONEKVM_FRPC", "/usr/bin/frpc");
  return std::string(name);
}

[[noreturn]] void Exec(std::vector<std::string> arguments) {
  std::vector<char *> values;
  values.reserve(arguments.size() + 1);
  for (std::string &argument : arguments)
    values.push_back(argument.data());
  values.push_back(nullptr);
  execv(values.front(), values.data());
  std::cerr << "onekvm-frp-controller: exec " << arguments.front() << ": "
            << std::strerror(errno) << '\n';
  std::_Exit(127);
}

std::string EscapeTOML(std::string_view input) {
  std::string output = "\"";
  for (unsigned char character : input) {
    switch (character) {
    case '\\':
      output += "\\\\";
      break;
    case '"':
      output += "\\\"";
      break;
    case '\n':
      output += "\\n";
      break;
    case '\r':
      output += "\\r";
      break;
    case '\t':
      output += "\\t";
      break;
    default:
      if (character < 0x20) {
        char encoded[8];
        std::snprintf(encoded, sizeof(encoded), "\\u%04x", character);
        output += encoded;
      } else {
        output.push_back(static_cast<char>(character));
      }
      break;
    }
  }
  output += '"';
  return output;
}

bool PrepareDirectory(const std::string &path, mode_t mode, std::string &error) {
  std::error_code filesystem_error;
  std::filesystem::create_directories(path, filesystem_error);
  if (filesystem_error) {
    error = "create directory " + path + ": " + filesystem_error.message();
    return false;
  }
  const int fd = open(path.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0) {
    error = "open directory " + path + ": " + std::strerror(errno);
    return false;
  }
  struct stat status {};
  const bool ready = fstat(fd, &status) == 0 &&
                     ((status.st_mode & 07777) == mode || fchmod(fd, mode) == 0);
  if (!ready)
    error = "set directory permissions " + path + ": " + std::strerror(errno);
  close(fd);
  return ready;
}

bool WriteSecret(const std::string &path, const std::string &data,
                 std::string &error) {
  struct stat status {};
  if (lstat(path.c_str(), &status) == 0) {
    if (!S_ISREG(status.st_mode)) {
      error = "not a regular file: " + path;
      return false;
    }
    if ((status.st_mode & 07777) == 0600 &&
        status.st_size == static_cast<off_t>(data.size())) {
      std::string existing;
      if (!ReadFile(path, false, existing, error))
        return false;
      if (existing == data)
        return true;
    }
  } else if (errno != ENOENT) {
    error = "inspect " + path + ": " + std::strerror(errno);
    return false;
  }

  std::string temporary = path + ".XXXXXX";
  const int fd = mkostemp(temporary.data(), O_CLOEXEC);
  if (fd < 0) {
    error = "create temporary file for " + path + ": " + std::strerror(errno);
    return false;
  }
  std::string_view remaining(data);
  while (!remaining.empty()) {
    const ssize_t written = write(fd, remaining.data(), remaining.size());
    if (written < 0 && errno == EINTR)
      continue;
    if (written <= 0) {
      error = "write " + path + ": " + std::strerror(errno);
      break;
    }
    remaining.remove_prefix(static_cast<std::size_t>(written));
  }
  const int closed = close(fd);
  if (remaining.empty()) {
    if (closed == 0 && rename(temporary.c_str(), path.c_str()) == 0)
      return true;
    error = "replace " + path + ": " + std::strerror(errno);
  }
  unlink(temporary.c_str());
  return false;
}

std::string RenderConfig(const Settings &settings, const std::string &token_path) {
  std::string output;
  output += "serverAddr = " + EscapeTOML(settings.server_addr) + "\n";
  output += "serverPort = " + std::to_string(settings.server_port) + "\n";
  output += "loginFailExit = false\n";
  output += "log.to = \"console\"\n";
  output += "log.level = \"info\"\n";
  output += "auth.method = \"token\"\n";
  output += "auth.tokenSource.type = \"file\"\n";
  output += "auth.tokenSource.file.path = " + EscapeTOML(token_path) + "\n";
  output += "transport.protocol = " + EscapeTOML(settings.transport) + "\n";
  output += settings.tls_enable ? "transport.tls.enable = true\n"
                                : "transport.tls.enable = false\n";
  for (const Proxy &proxy : settings.proxies) {
    output += "\n[[proxies]]\n";
    output += "name = " + EscapeTOML(proxy.name) + "\n";
    output += "type = " + EscapeTOML(proxy.type) + "\n";
    output += "localIP = " + EscapeTOML(proxy.local_ip) + "\n";
    output += "localPort = " + std::to_string(proxy.local_port) + "\n";
    if (proxy.type == "tcp" || proxy.type == "udp")
      output += "remotePort = " + std::to_string(proxy.remote_port) + "\n";
    if (!proxy.custom_domains.empty() &&
        (proxy.type == "http" || proxy.type == "https")) {
      output += "customDomains = [" + EscapeTOML(proxy.custom_domains) + "]\n";
    }
  }
  return output;
}

std::string EffectiveConfig(const Settings &settings,
                            const std::string &token_path) {
  if (settings.use_custom_config)
    return settings.custom_config;
  return RenderConfig(settings, token_path);
}

void PrintPlan(json_object *response, bool start) {
  json_object *plan = json_object_new_object();
  json_object *actions = json_object_new_array();
  if (start) {
    json_object *ensure = json_object_new_object();
    json_object_object_add(ensure, "type", json_object_new_string("ensure"));
    json_object_object_add(ensure, "name", json_object_new_string("frpc"));
    json_object *command = json_object_new_array();
    json_object_array_add(
        command, json_object_new_string("bin/onekvm-frp-controller"));
    json_object_array_add(command, json_object_new_string("--run"));
    json_object_object_add(ensure, "command", command);
    json_object_object_add(ensure, "restart",
                           json_object_new_string("on-failure"));
    json_object_array_add(actions, ensure);
  } else {
    json_object *remove = json_object_new_object();
    json_object_object_add(remove, "type",
                           json_object_new_string("remove_all"));
    json_object_array_add(actions, remove);
  }
  json_object_object_add(plan, "actions", actions);
  if (response != nullptr)
    json_object_object_add(plan, "response", response);
  std::cout << json_object_to_json_string_ext(plan, JSON_C_TO_STRING_PLAIN)
            << '\n'
            << std::flush;
  json_object_put(plan);
}

void PrintReplacePlan() {
  json_object *plan = json_object_new_object();
  json_object *actions = json_object_new_array();
  json_object *remove = json_object_new_object();
  json_object_object_add(remove, "type", json_object_new_string("remove_all"));
  json_object_array_add(actions, remove);
  json_object *ensure = json_object_new_object();
  json_object_object_add(ensure, "type", json_object_new_string("ensure"));
  json_object_object_add(ensure, "name", json_object_new_string("frpc"));
  json_object *command = json_object_new_array();
  json_object_array_add(command,
                        json_object_new_string("bin/onekvm-frp-controller"));
  json_object_array_add(command, json_object_new_string("--run"));
  json_object_object_add(ensure, "command", command);
  json_object_object_add(ensure, "restart",
                         json_object_new_string("on-failure"));
  json_object_array_add(actions, ensure);
  json_object_object_add(plan, "actions", actions);
  std::cout << json_object_to_json_string_ext(plan, JSON_C_TO_STRING_PLAIN)
            << '\n'
            << std::flush;
  json_object_put(plan);
}

bool ServiceRunning() {
  // The helper puts its command processes and each supervised service in
  // separate cgroups. Check the executable as well as cgroup membership:
  // the controller may still be preparing files or about to exit.
  constexpr auto service = "frpc";
  const auto executable = Executable("frpc");
  std::ifstream groups("/proc/self/cgroup");
  std::string line;
  if (!std::getline(groups, line) || line.compare(0, 4, "0::/") != 0)
    return false;
  const std::filesystem::path supervisor = line.substr(4);
  if (supervisor.filename() != "supervisor")
    return false;
  const auto group = "/sys/fs/cgroup" / supervisor.parent_path();
  std::ifstream processes(group / "instances" / service / "cgroup.procs");
  unsigned pid;
  while (processes >> pid) {
    std::error_code error;
    if (std::filesystem::equivalent("/proc/" + std::to_string(pid) + "/exe",
                                    executable, error))
      return true;
  }
  return false;
}

void PrintStatus(const Settings &settings) {
  json_object *response = json_object_new_object();
  json_object_object_add(response, "ready",
                         json_object_new_boolean(Ready(settings)));
  json_object_object_add(response, "running",
                         json_object_new_boolean(Ready(settings) && ServiceRunning()));
  json_object_object_add(response, "serviceEnabled",
                         json_object_new_boolean(settings.service_enabled));
  json_object_object_add(response, "serverAddr",
                         json_object_new_string(settings.server_addr.c_str()));
  json_object_object_add(response, "serverPort",
                         json_object_new_int(settings.server_port));
  json_object_object_add(response, "transport",
                         json_object_new_string(settings.transport.c_str()));
  json_object_object_add(response, "tlsEnable",
                         json_object_new_boolean(settings.tls_enable));
  json_object_object_add(response, "useCustomConfig",
                         json_object_new_boolean(settings.use_custom_config));
  json_object_object_add(response, "proxyCount",
                         json_object_new_int(static_cast<int>(settings.proxies.size())));
  json_object *proxies = json_object_new_array();
  for (const Proxy &proxy : settings.proxies) {
    json_object *item = json_object_new_object();
    json_object_object_add(item, "name",
                           json_object_new_string(proxy.name.c_str()));
    json_object_object_add(item, "type",
                           json_object_new_string(proxy.type.c_str()));
    json_object_object_add(item, "localIP",
                           json_object_new_string(proxy.local_ip.c_str()));
    json_object_object_add(item, "localPort",
                           json_object_new_int(proxy.local_port));
    json_object_object_add(item, "remotePort",
                           json_object_new_int(proxy.remote_port));
    json_object_object_add(
        item, "customDomains",
        json_object_new_string(proxy.custom_domains.c_str()));
    json_object_array_add(proxies, item);
  }
  json_object_object_add(response, "proxies", proxies);
  json_object *plan = json_object_new_object();
  json_object_object_add(plan, "actions", json_object_new_array());
  json_object_object_add(plan, "response", response);
  std::cout << json_object_to_json_string_ext(plan, JSON_C_TO_STRING_PLAIN)
            << '\n'
            << std::flush;
  json_object_put(plan);
}

void PrintConfig(const Settings &settings) {
  const std::string content =
      EffectiveConfig(settings, GeneratedConfigDirectory() + "/token");
  json_object *response = json_object_new_object();
  json_object_object_add(response, "filename",
                         json_object_new_string("frpc.toml"));
  json_object_object_add(response, "content",
                         json_object_new_string(content.c_str()));
  json_object_object_add(response, "custom",
                         json_object_new_boolean(settings.use_custom_config));
  json_object *plan = json_object_new_object();
  json_object_object_add(plan, "actions", json_object_new_array());
  json_object_object_add(plan, "response", response);
  std::cout << json_object_to_json_string_ext(plan, JSON_C_TO_STRING_PLAIN)
            << '\n'
            << std::flush;
  json_object_put(plan);
}

bool PrepareConfig(const Settings &settings, const std::string &data,
                   std::string &error) {
  const std::string token_path = data + "/token";
  if (!settings.token.empty() &&
      !WriteSecret(token_path, settings.token, error))
    return false;
  return WriteSecret(data + "/frpc.toml", EffectiveConfig(settings, token_path), error);
}

bool Controller(std::string &error) {
  json_object *root = ReadCinJSON(error);
  if (root == nullptr || !json_object_is_type(root, json_type_object)) {
    if (root != nullptr)
      json_object_put(root);
    return false;
  }
  json_object *event_value = nullptr;
  json_object *id_value = nullptr;
  json_object *enabled_value = nullptr;
  const bool valid =
      json_object_object_get_ex(root, "event", &event_value) &&
      json_object_is_type(event_value, json_type_string) &&
      json_object_object_get_ex(root, "extension_id", &id_value) &&
      json_object_is_type(id_value, json_type_string) &&
      json_object_object_get_ex(root, "enabled", &enabled_value) &&
      json_object_is_type(enabled_value, json_type_boolean);
  if (!valid || std::string_view(json_object_get_string(id_value)) !=
                    kExtensionID) {
    json_object_put(root);
    error = "unsupported controller event";
    return false;
  }
  const std::string event = json_object_get_string(event_value);
  const bool enabled = json_object_get_boolean(enabled_value) != 0;
  if (event == "invoke") {
    json_object *method_value = nullptr;
    const bool method_valid =
        json_object_object_get_ex(root, "method", &method_value) &&
        json_object_is_type(method_value, json_type_string);
    const std::string method =
        method_valid ? json_object_get_string(method_value) : "";
    json_object_put(root);
    if (method != "status" && method != "config") {
      error = "unknown public method " + method;
      return false;
    }
    Settings settings;
    if (!LoadSettings(true, settings, error))
      return false;
    if (method == "config")
      PrintConfig(settings);
    else
      PrintStatus(settings);
    return true;
  }
  json_object_put(root);
  if (event != "enable" && event != "disable" && event != "reconcile" &&
      event != "config_changed") {
    error = "unsupported controller lifecycle event " + event;
    return false;
  }
  Settings settings;
  if (!LoadSettings(true, settings, error))
    return false;
  if (!enabled || event == "disable" || !Ready(settings)) {
    PrintPlan(nullptr, false);
    return true;
  }
  if (event == "enable" || event == "config_changed") {
    const auto data = GeneratedConfigDirectory();
    if (!PrepareDirectory(data, 0750, error) ||
        !PrepareConfig(settings, data, error))
      return false;
  }
  if (event == "config_changed")
    PrintReplacePlan();
  else
    PrintPlan(nullptr, true);
  return true;
}

int Run(std::string &error) {
  Settings settings;
  if (!LoadSettings(false, settings, error))
    return 1;
  if (!Ready(settings)) {
    error = "frp client is not configured";
    return 1;
  }
  const std::string data = GeneratedConfigDirectory();
  if (!PrepareDirectory(data, 0750, error))
    return 1;
  if (!PrepareConfig(settings, data, error))
    return 1;
  const std::string config_path = data + "/frpc.toml";
  Exec({Executable("frpc"), "-c", config_path});
}

} // namespace

int main(int argc, char **argv) {
  std::string error;
  int result = 1;
  if (argc == 2 && std::string_view(argv[1]) == "--controller") {
    result = Controller(error) ? 0 : 1;
  } else if (argc == 2 && std::string_view(argv[1]) == "--health") {
    Settings settings;
    if (LoadSettings(true, settings, error)) {
      if (!Ready(settings) || ServiceRunning())
        result = 0;
      else
        error = "frpc is not running";
    }
  } else if (argc == 2 && std::string_view(argv[1]) == "--run") {
    result = Run(error);
  } else {
    error = "usage: onekvm-frp-controller [--controller|--health|--run]";
  }
  if (result != 0)
    std::cerr << "onekvm-frp-controller: " << error << '\n';
  return result;
}
