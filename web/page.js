(() => {
  const runtime = window.OneKVMPluginUI.v1
  const { computed, defineComponent, h, onBeforeUnmount, onMounted, ref } = runtime.vue
  const { NAlert, NButton, NCard, NInput, NInputNumber, NSelect, NSpace, NSpin, NSwitch, NTabPane, NTabs, NTag, useMessage } = runtime.naive
  const labels = runtime.i18n.createMessages({
    'zh-TW': { title: 'frp', description: '連到自建 frps，轉發本機埠。', status: '連線狀態', stopped: '服務未執行', ready: '已設定，等待連線', missing: '尚未填寫伺服器或令牌', offline: 'frpc 尚未啟動', server: 'frps', transport: '傳輸', proxies: '代理', empty: '尚未新增代理。', add: '新增', remove: '移除', name: '名稱', type: '類型', localIP: '本機 IP', localPort: '本機埠', remotePort: '遠端埠', domain: '自訂網域（HTTP/HTTPS）', settings: '連線設定', enabled: '啟用 frp 用戶端', serverAddr: 'frps 位址', serverPort: 'frps 連接埠', token: '認證權杖', tls: '加密控制連線', save: '儲存設定', saved: 'frp 設定已儲存。', refresh: '重新整理', formTab: '設定', fileTab: '設定檔', fileHint: '儲存後將使用這份設定檔連線；在設定頁儲存後會切回表單設定。', fileActive: 'frpc 正在使用這份檔案。', useForm: '改用表單產生', fileSaved: '設定檔已儲存。', fileEmpty: '設定檔是空的。', fileName: 'frpc.toml' },
    zh: { title: 'frp', description: '连到自建 frps，转发本机端口。', status: '连接状态', stopped: '服务未运行', ready: '已配置，等待连接', missing: '尚未填写服务器或令牌', offline: 'frpc 尚未启动', server: 'frps', transport: '传输', proxies: '代理', empty: '尚未添加代理。', add: '添加', remove: '移除', name: '名称', type: '类型', localIP: '本机 IP', localPort: '本机端口', remotePort: '远程端口', domain: '自定义域名（HTTP/HTTPS）', settings: '连接设置', enabled: '启用 frp 客户端', serverAddr: 'frps 地址', serverPort: 'frps 端口', token: '认证令牌', tls: '加密控制连接', save: '保存设置', saved: 'frp 设置已保存。', refresh: '刷新', formTab: '设置', fileTab: '配置文件', fileHint: '保存后将使用这份配置文件连接；在设置页保存后会切回表单配置。', fileActive: 'frpc 正在使用这份文件。', useForm: '改用表单生成', fileSaved: '配置文件已保存。', fileEmpty: '配置文件是空的。', fileName: 'frpc.toml' },
    en: { title: 'frp', description: 'Connect to a self-hosted frps and forward local ports.', status: 'Connection status', stopped: 'Service is stopped', ready: 'Configured and waiting to connect', missing: 'Server address or token is missing', offline: 'frpc is not running', server: 'frps', transport: 'Transport', proxies: 'Proxies', empty: 'No proxies have been added.', add: 'Add', remove: 'Remove', name: 'Name', type: 'Type', localIP: 'Local IP', localPort: 'Local port', remotePort: 'Remote port', domain: 'Custom domain (HTTP/HTTPS)', settings: 'Connection settings', enabled: 'Enable frp client', serverAddr: 'frps address', serverPort: 'frps port', token: 'Authentication token', tls: 'Encrypt control connection', save: 'Save settings', saved: 'frp settings saved.', refresh: 'Refresh', formTab: 'Settings', fileTab: 'Config file', fileHint: 'After you save, the connection uses this file. Saving the settings tab switches back to the form configuration.', fileActive: 'frpc is using this file.', useForm: 'Use generated file', fileSaved: 'Config file saved.', fileEmpty: 'The config file is empty.', fileName: 'frpc.toml' },
  })
  const namePattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/
  const typeOptions = ['tcp', 'udp', 'http', 'https'].map((value) => ({ label: value, value }))
  const transportOptions = ['tcp', 'kcp', 'quic', 'websocket', 'wss'].map((value) => ({ label: value, value }))

  function parseProxies(settings) {
    try {
      const parsed = JSON.parse(typeof settings.proxies_json === 'string' ? settings.proxies_json : '[]')
      if (!Array.isArray(parsed)) return []
      return parsed.slice(0, 16).map((item, index) => ({
        name: String(item?.name || `proxy${index + 1}`),
        type: ['tcp', 'udp', 'http', 'https'].includes(item?.type) ? item.type : 'tcp',
        local_ip: String(item?.local_ip || '127.0.0.1'),
        local_port: Number(item?.local_port || 443),
        remote_port: Number(item?.remote_port || 0),
        custom_domains: String(item?.custom_domains || ''),
      }))
    } catch (_) {
      return []
    }
  }

  const Page = defineComponent({
    name: 'FrpPage',
    props: { host: { type: Object, required: true } },
    setup(props) {
      const initial = props.host.extension.value.settings
      const serviceEnabled = ref(initial.service_enabled !== false)
      const serverAddr = ref(String(initial.server_addr || ''))
      const serverPort = ref(Number(initial.server_port ?? 7000))
      const token = ref(String(initial.token || ''))
      const transport = ref(String(initial.transport || 'tcp'))
      const tlsEnable = ref(initial.tls_enable !== false)
      const proxies = ref(parseProxies(initial))
      const useCustom = ref(initial.use_custom_config === true)
      const configText = ref(String(initial.custom_config || ''))
      const configSaved = ref(configText.value)
      const useCustomSaved = ref(useCustom.value)
      const tab = ref('form')
      const saveMode = ref('form')
      const status = ref({ ready: false, serverAddr: '', serverPort: 7000, transport: 'tcp', proxyCount: 0, proxies: [] })
      const loading = ref(false)
      const busy = ref('')
      const error = ref('')
      const saved = ref('')
      const message = useMessage()
      let timer = null

      const snapshot = () => JSON.stringify([serviceEnabled.value, serverAddr.value, serverPort.value, token.value, transport.value, tlsEnable.value, proxies.value, useCustom.value])
      saved.value = snapshot()
      const formDirty = computed(() => snapshot() !== saved.value)
      const fileDirty = computed(() => configText.value !== configSaved.value || useCustom.value !== useCustomSaved.value)
      const dirty = computed(() => saveMode.value === 'file' ? fileDirty.value : formDirty.value)
      const formValid = computed(() => serverAddr.value.length <= 253 && token.value.length <= 4096 &&
        Number.isInteger(serverPort.value) && serverPort.value >= 1 && serverPort.value <= 65535 &&
        proxies.value.length <= 16 && proxies.value.every((proxy) => namePattern.test(proxy.name) &&
          proxy.local_ip.length > 0 && proxy.local_ip.length <= 253 &&
          Number.isInteger(proxy.local_port) && proxy.local_port >= 1 && proxy.local_port <= 65535 &&
          Number.isInteger(proxy.remote_port) && proxy.remote_port >= 0 && proxy.remote_port <= 65535 &&
          ((proxy.type !== 'tcp' && proxy.type !== 'udp') || proxy.remote_port >= 1) &&
          ((proxy.type !== 'http' && proxy.type !== 'https') || proxy.custom_domains.trim().length > 0)))
      const fileValid = computed(() => configText.value.length <= 4096 && configText.value.trim().length > 0)
      const valid = computed(() => saveMode.value === 'file' ? fileValid.value : formValid.value)

      const unregister = props.host.registerSettings({
        dirty,
        valid,
        showHostActions: false,
        collect: () => ({
          service_enabled: serviceEnabled.value,
          server_addr: serverAddr.value,
          server_port: serverPort.value,
          token: token.value,
          transport: transport.value,
          tls_enable: tlsEnable.value,
          proxies_json: JSON.stringify(proxies.value),
          use_custom_config: saveMode.value === 'file',
          custom_config: configText.value,
        }),
        reset: (settings) => {
          serviceEnabled.value = settings.service_enabled !== false
          serverAddr.value = String(settings.server_addr || '')
          serverPort.value = Number(settings.server_port ?? 7000)
          token.value = String(settings.token || '')
          transport.value = String(settings.transport || 'tcp')
          tlsEnable.value = settings.tls_enable !== false
          proxies.value = parseProxies(settings)
          useCustom.value = settings.use_custom_config === true
          configText.value = String(settings.custom_config || configText.value || '')
          configSaved.value = configText.value
          useCustomSaved.value = useCustom.value
          saved.value = snapshot()
        },
      })

      async function refresh(showSpinner = false) {
        if (loading.value) return
        loading.value = true
        if (showSpinner) busy.value = 'refresh'
        try {
          const next = await props.host.invoke('status')
          status.value = next && typeof next === 'object' && next.response ? next.response : (next || status.value)
          error.value = ''
        } catch (reason) {
          error.value = reason instanceof Error ? reason.message : String(reason)
        } finally {
          loading.value = false
          if (busy.value === 'refresh') busy.value = ''
        }
      }

      async function loadConfig() {
        if (fileDirty.value) return
        try {
          const next = await props.host.invoke('config')
          const body = next && typeof next === 'object' && next.response ? next.response : next
          if (body && typeof body.content === 'string') {
            configText.value = body.content
            configSaved.value = body.content
            useCustom.value = body.custom === true
            useCustomSaved.value = useCustom.value
          }
        } catch (reason) {
          error.value = reason instanceof Error ? reason.message : String(reason)
        }
      }

      async function saveSettings() {
        if (busy.value) return
        saveMode.value = 'form'
        if (!formValid.value) return
        busy.value = 'save'
        try {
          if (await props.host.saveSettings()) {
            useCustom.value = false
            useCustomSaved.value = false
            saved.value = snapshot()
            message.success(labels.saved)
            await refresh()
            await loadConfig()
          }
        } finally {
          busy.value = ''
        }
      }

      async function saveFile() {
        if (busy.value) return
        saveMode.value = 'file'
        if (!fileValid.value) return
        busy.value = 'save-file'
        try {
          if (await props.host.saveSettings()) {
            useCustom.value = true
            useCustomSaved.value = true
            configSaved.value = configText.value
            saved.value = snapshot()
            message.success(labels.fileSaved)
            await refresh()
          }
        } finally {
          busy.value = ''
        }
      }

      onMounted(() => {
        void refresh(true)
        void loadConfig()
        timer = window.setInterval(() => { void refresh(false) }, 4000)
      })
      onBeforeUnmount(() => {
        unregister()
        if (timer !== null) window.clearInterval(timer)
      })

      const stack = (nodes) => h(NSpace, { vertical: true, size: 16, itemStyle: { width: '100%' } }, { default: () => nodes })
      return () => {
        const endpoint = status.value.serverAddr ? `${status.value.serverAddr}:${status.value.serverPort}` : ''
        return h('section', { class: 'tn-page' }, [
        h('div', { class: 'tn-heading' }, [
          h('p', labels.description),
          h(NButton, { secondary: true, size: 'small', loading: busy.value === 'refresh', disabled: Boolean(busy.value && busy.value !== 'refresh'), onClick: () => refresh(true) }, { default: () => labels.refresh }),
        ]),
        error.value ? h(NAlert, { type: 'error', showIcon: false }, { default: () => error.value }) : null,
        h(NTabs, { type: 'line', value: tab.value, 'onUpdate:value': (value) => { tab.value = value; if (value === 'file') void loadConfig() } }, {
          default: () => [
            h(NTabPane, { name: 'form', tab: labels.formTab }, { default: () => stack([
              h(NSpin, { show: loading.value && busy.value === 'refresh' }, { default: () => h(NCard, { size: 'small', class: 'tn-status' }, { default: () => [
                h(NTag, { size: 'small', type: status.value.ready ? (status.value.running === false ? 'error' : 'success') : 'warning', bordered: false }, { default: () => status.value.ready ? (status.value.running === false ? labels.stopped : labels.ready) : labels.missing }),
                endpoint ? h('code', { class: 'tn-endpoint' }, endpoint) : null,
                useCustom.value ? h(NTag, { size: 'small', bordered: false }, { default: () => labels.fileTab }) : null,
              ] }) }),
              h(NCard, { size: 'small', title: labels.settings }, { default: () => [
                h('label', { class: 'tn-switch' }, [h('span', labels.enabled), h(NSwitch, { value: serviceEnabled.value, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serviceEnabled.value = value } })]),
                h('div', { class: 'tn-grid' }, [
                  h('label', [h('span', labels.serverAddr), h(NInput, { value: serverAddr.value, placeholder: 'frps.example.com', maxlength: 253, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serverAddr.value = value } })]),
                  h('label', [h('span', labels.serverPort), h(NInputNumber, { value: serverPort.value, min: 1, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serverPort.value = value ?? 7000 } })]),
                  h('label', { class: 'tn-span' }, [h('span', labels.token), h(NInput, { value: token.value, type: 'password', showPasswordOn: 'click', placeholder: '', maxlength: 4096, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { token.value = value } })]),
                  h('label', [h('span', labels.transport), h(NSelect, { value: transport.value, options: transportOptions, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { transport.value = value } })]),
                  h('label', [h('span', labels.tls), h(NSwitch, { value: tlsEnable.value, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { tlsEnable.value = value } })]),
                ]),
              ] }),
              h(NCard, { size: 'small', title: labels.proxies }, {
                'header-extra': () => h(NButton, { size: 'small', disabled: proxies.value.length >= 16 || Boolean(busy.value), onClick: () => { proxies.value = [...proxies.value, { name: `onekvm-${proxies.value.length + 1}`, type: 'tcp', local_ip: '127.0.0.1', local_port: 443, remote_port: 8443, custom_domains: '' }] } }, { default: () => labels.add }),
                default: () => proxies.value.length === 0 ? h('span', { class: 'tn-muted' }, labels.empty) : h(NSpace, { vertical: true, size: 12, itemStyle: { width: '100%' } }, { default: () => proxies.value.map((proxy, index) => h(NCard, { size: 'small', embedded: true, title: proxy.name || labels.name, key: `${index}` }, {
                  'header-extra': () => h(NButton, { size: 'small', quaternary: true, type: 'error', disabled: Boolean(busy.value), onClick: () => { proxies.value = proxies.value.filter((_, current) => current !== index) } }, { default: () => labels.remove }),
                  default: () => h('div', { class: 'tn-grid' }, [
                    h('label', [h('span', labels.name), h(NInput, { value: proxy.name, maxlength: 32, placeholder: 'web', disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.name = value } })]),
                    h('label', [h('span', labels.type), h(NSelect, { value: proxy.type, options: typeOptions, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.type = value } })]),
                    h('label', [h('span', labels.localIP), h(NInput, { value: proxy.local_ip, maxlength: 253, placeholder: '127.0.0.1', disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.local_ip = value } })]),
                    h('label', [h('span', labels.localPort), h(NInputNumber, { value: proxy.local_port, min: 1, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.local_port = value ?? 443 } })]),
                    h('label', [h('span', labels.remotePort), h(NInputNumber, { value: proxy.remote_port, min: 0, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.remote_port = value ?? 0 } })]),
                    (proxy.type === 'http' || proxy.type === 'https') ? h('label', { class: 'tn-span' }, [h('span', labels.domain), h(NInput, { value: proxy.custom_domains, maxlength: 1024, placeholder: 'kvm.example.com', disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.custom_domains = value } })]) : null,
                  ]),
                })) }),
              }),
              h('div', { class: 'tn-save' }, [h(NButton, { type: 'primary', loading: busy.value === 'save', disabled: !formDirty.value || !formValid.value || Boolean(busy.value && busy.value !== 'save'), onClick: saveSettings }, { default: () => labels.save })]),
            ]) }),
            h(NTabPane, { name: 'file', tab: labels.fileTab }, { default: () => h(NCard, { size: 'small', title: labels.fileName }, { default: () => [
              h('p', { class: 'tn-muted' }, labels.fileHint),
              useCustom.value ? h(NAlert, { type: 'info', showIcon: false }, { default: () => labels.fileActive }) : null,
              h(NInput, { type: 'textarea', value: configText.value, rows: 18, disabled: Boolean(busy.value), inputProps: { spellcheck: false, class: 'tn-config' }, 'onUpdate:value': (value) => { configText.value = value } }),
              h('div', { class: 'tn-save' }, [
                h(NButton, { secondary: true, disabled: !useCustom.value || !formValid.value || Boolean(busy.value), onClick: saveSettings }, { default: () => labels.useForm }),
                h(NButton, { type: 'primary', loading: busy.value === 'save-file', disabled: !fileDirty.value || !fileValid.value || Boolean(busy.value && busy.value !== 'save-file'), onClick: saveFile }, { default: () => labels.save }),
              ]),
            ] }) }),
          ],
        }),
      ])
      }
    },
  })

  runtime.register('frp', {
    apiVersion: 1,
    component: Page,
    styles: [`
      .tn-page { display: grid; gap: 16px; container-type: inline-size; }
      .tn-page .n-tab-pane { padding-top: 12px; }
      .tn-page .n-space { width: 100%; }
      .tn-page .n-card { box-shadow: none; }
      .tn-page .n-card > .n-card-content { display: grid; gap: 12px; }
      .tn-page .tn-status > .n-card-content { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
      .tn-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .tn-heading p { margin: 0; max-width: 68ch; color: var(--n-text-color-3, #888); font-size: 13px; line-height: 1.45; }
      .tn-endpoint { min-width: 0; overflow: hidden; color: var(--n-text-color-1, #e5e7eb); font-family: var(--onekvm-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 13px; font-variant-numeric: tabular-nums; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
      .tn-page .n-card-header__main { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tn-muted, .tn-page .n-card small { margin: 0; color: var(--n-text-color-3, #888); font-size: 12px; line-height: 1.45; }
      .tn-page .n-card > .n-card-content > p.tn-muted { font-size: 13px; }
      .tn-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px 14px; }
      .tn-grid > label, .tn-field { display: grid; gap: 6px; min-width: 0; font-size: 13px; }
      .tn-grid .n-switch { justify-self: start; }
      .tn-switch { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 36px; font-size: 13px; }
      .tn-span { grid-column: 1 / -1; }
      .tn-save { display: flex; justify-content: flex-end; gap: 8px; }
      .tn-page .n-input__textarea-el { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      @container (min-width: 560px) { .tn-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @container (max-width: 420px) {
        .tn-heading { flex-direction: column; align-items: stretch; }
      }
    `],
  })
})()
