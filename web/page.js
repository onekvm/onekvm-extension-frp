(() => {
  const runtime = window.OneKVMPluginUI.v1
  const { computed, defineComponent, h, onBeforeUnmount, onMounted, ref } = runtime.vue
  const { NAlert, NButton, NInput, NInputNumber, NSelect, NSpin, NSwitch, NTag, useMessage } = runtime.naive
  const labels = runtime.i18n.createMessages({
    'zh-TW': { title: 'frp 用戶端', description: '連到自建 frps，將 OneKVM 的本機埠轉到公網，無需在路由器開埠。', status: '連線狀態', ready: '已設定，等待連線', missing: '尚未填寫伺服器或令牌', offline: 'frpc 尚未啟動', server: 'frps', transport: '傳輸', proxies: '代理', empty: '尚未新增代理。', add: '新增', remove: '移除', name: '名稱', type: '類型', localIP: '本機 IP', localPort: '本機埠', remotePort: '遠端埠', domain: '自訂網域（HTTP/HTTPS）', settings: '連線設定', enabled: '啟用 frp 用戶端', serverAddr: 'frps 位址', serverPort: 'frps 連接埠', token: '認證權杖', tls: '加密控制連線', save: '儲存設定', saved: 'frp 設定已儲存。', refresh: '重新整理' },
    zh: { title: 'frp 客户端', description: '连到自建 frps，把 OneKVM 的本机端口转到公网，无需在路由器开端口。', status: '连接状态', ready: '已配置，等待连接', missing: '尚未填写服务器或令牌', offline: 'frpc 尚未启动', server: 'frps', transport: '传输', proxies: '代理', empty: '尚未添加代理。', add: '添加', remove: '移除', name: '名称', type: '类型', localIP: '本机 IP', localPort: '本机端口', remotePort: '远程端口', domain: '自定义域名（HTTP/HTTPS）', settings: '连接设置', enabled: '启用 frp 客户端', serverAddr: 'frps 地址', serverPort: 'frps 端口', token: '认证令牌', tls: '加密控制连接', save: '保存设置', saved: 'frp 设置已保存。', refresh: '刷新' },
    en: { title: 'frp client', description: 'Connect to a self-hosted frps and publish local OneKVM ports without opening inbound router ports.', status: 'Connection status', ready: 'Configured and waiting to connect', missing: 'Server address or token is missing', offline: 'frpc is not running', server: 'frps', transport: 'Transport', proxies: 'Proxies', empty: 'No proxies have been added.', add: 'Add', remove: 'Remove', name: 'Name', type: 'Type', localIP: 'Local IP', localPort: 'Local port', remotePort: 'Remote port', domain: 'Custom domain (HTTP/HTTPS)', settings: 'Connection settings', enabled: 'Enable frp client', serverAddr: 'frps address', serverPort: 'frps port', token: 'Authentication token', tls: 'Encrypt control connection', save: 'Save settings', saved: 'frp settings saved.', refresh: 'Refresh' },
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
      const status = ref({ ready: false, serverAddr: '', serverPort: 7000, transport: 'tcp', proxyCount: 0, proxies: [] })
      const loading = ref(false)
      const busy = ref('')
      const error = ref('')
      const saved = ref('')
      const message = useMessage()
      let timer = null

      const snapshot = () => JSON.stringify([serviceEnabled.value, serverAddr.value, serverPort.value, token.value, transport.value, tlsEnable.value, proxies.value])
      saved.value = snapshot()
      const dirty = computed(() => snapshot() !== saved.value)
      const valid = computed(() => serverAddr.value.length <= 253 && token.value.length <= 4096 &&
        Number.isInteger(serverPort.value) && serverPort.value >= 1 && serverPort.value <= 65535 &&
        proxies.value.length <= 16 && proxies.value.every((proxy) => namePattern.test(proxy.name) &&
          proxy.local_ip.length > 0 && proxy.local_ip.length <= 253 &&
          Number.isInteger(proxy.local_port) && proxy.local_port >= 1 && proxy.local_port <= 65535 &&
          Number.isInteger(proxy.remote_port) && proxy.remote_port >= 0 && proxy.remote_port <= 65535 &&
          ((proxy.type !== 'tcp' && proxy.type !== 'udp') || proxy.remote_port >= 1) &&
          ((proxy.type !== 'http' && proxy.type !== 'https') || proxy.custom_domains.trim().length > 0)))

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
        }),
        reset: (settings) => {
          serviceEnabled.value = settings.service_enabled !== false
          serverAddr.value = String(settings.server_addr || '')
          serverPort.value = Number(settings.server_port ?? 7000)
          token.value = String(settings.token || '')
          transport.value = String(settings.transport || 'tcp')
          tlsEnable.value = settings.tls_enable !== false
          proxies.value = parseProxies(settings)
          saved.value = snapshot()
        },
      })

      async function refresh(showSpinner = false) {
        if (loading.value) return
        loading.value = true
        if (showSpinner) busy.value = 'refresh'
        try {
          status.value = await props.host.invoke('status')
          error.value = ''
        } catch (reason) {
          error.value = reason instanceof Error ? reason.message : String(reason)
        } finally {
          loading.value = false
          if (busy.value === 'refresh') busy.value = ''
        }
      }

      async function saveSettings() {
        if (!valid.value || busy.value) return
        busy.value = 'save'
        try {
          if (await props.host.saveSettings()) {
            saved.value = snapshot()
            message.success(labels.saved)
            await refresh()
          }
        } finally {
          busy.value = ''
        }
      }

      onMounted(() => {
        void refresh(true)
        timer = window.setInterval(() => { void refresh(false) }, 4000)
      })
      onBeforeUnmount(() => {
        unregister()
        if (timer !== null) window.clearInterval(timer)
      })

      return () => h('section', { class: 'ok-page' }, [
        h('div', { class: 'ok-heading' }, [
          h('div', [h('h2', labels.title), h('p', labels.description)]),
          h(NButton, { secondary: true, loading: busy.value === 'refresh', disabled: Boolean(busy.value && busy.value !== 'refresh'), onClick: () => refresh(true) }, { default: () => labels.refresh }),
        ]),
        error.value ? h(NAlert, { type: 'error', showIcon: false }, { default: () => error.value }) : null,
        h(NSpin, { show: loading.value && !status.value.serverAddr }, { default: () => h('article', { class: 'ok-card' }, [
          h('div', { class: 'ok-status-title' }, [
            h('strong', labels.status),
            h(NTag, { type: status.value.ready ? 'success' : 'warning', bordered: false }, { default: () => status.value.ready ? labels.ready : labels.missing }),
          ]),
          status.value.serverAddr ? h('span', `${labels.server}: ${status.value.serverAddr}:${status.value.serverPort}`) : h('span', { class: 'ok-muted' }, labels.offline),
          h('small', `${labels.transport}: ${status.value.transport || 'tcp'}`),
        ]) }),
        h('article', { class: 'ok-card' }, [
          h('strong', labels.settings),
          h('label', { class: 'ok-switch' }, [h('span', labels.enabled), h(NSwitch, { value: serviceEnabled.value, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serviceEnabled.value = value } })]),
          h('div', { class: 'ok-grid' }, [
            h('label', [h('span', labels.serverAddr), h(NInput, { value: serverAddr.value, maxlength: 253, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serverAddr.value = value } })]),
            h('label', [h('span', labels.serverPort), h(NInputNumber, { value: serverPort.value, min: 1, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { serverPort.value = value ?? 7000 } })]),
            h('label', [h('span', labels.token), h(NInput, { value: token.value, type: 'password', showPasswordOn: 'click', maxlength: 4096, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { token.value = value } })]),
            h('label', [h('span', labels.transport), h(NSelect, { value: transport.value, options: transportOptions, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { transport.value = value } })]),
            h('label', { class: 'ok-switch' }, [h('span', labels.tls), h(NSwitch, { value: tlsEnable.value, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { tlsEnable.value = value } })]),
          ]),
        ]),
        h('article', { class: 'ok-card' }, [
          h('div', { class: 'ok-status-title' }, [h('strong', labels.proxies), h(NButton, { size: 'small', disabled: proxies.value.length >= 16 || Boolean(busy.value), onClick: () => { proxies.value = [...proxies.value, { name: `onekvm-${proxies.value.length + 1}`, type: 'tcp', local_ip: '127.0.0.1', local_port: 443, remote_port: 8443, custom_domains: '' }] } }, { default: () => labels.add })]),
          proxies.value.length === 0 ? h('span', { class: 'ok-muted' }, labels.empty) : proxies.value.map((proxy, index) => h('div', { class: 'ok-proxy', key: `${proxy.name}-${index}` }, [
            h('div', { class: 'ok-grid' }, [
              h('label', [h('span', labels.name), h(NInput, { value: proxy.name, maxlength: 32, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.name = value } })]),
              h('label', [h('span', labels.type), h(NSelect, { value: proxy.type, options: typeOptions, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.type = value } })]),
              h('label', [h('span', labels.localIP), h(NInput, { value: proxy.local_ip, maxlength: 253, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.local_ip = value } })]),
              h('label', [h('span', labels.localPort), h(NInputNumber, { value: proxy.local_port, min: 1, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.local_port = value ?? 443 } })]),
              h('label', [h('span', labels.remotePort), h(NInputNumber, { value: proxy.remote_port, min: 0, max: 65535, disabled: Boolean(busy.value), 'onUpdate:value': (value) => { proxy.remote_port = value ?? 0 } })]),
              h('label', [h('span', labels.domain), h(NInput, { value: proxy.custom_domains, maxlength: 1024, disabled: Boolean(busy.value) || (proxy.type !== 'http' && proxy.type !== 'https'), 'onUpdate:value': (value) => { proxy.custom_domains = value } })]),
            ]),
            h(NButton, { size: 'small', type: 'error', secondary: true, disabled: Boolean(busy.value), onClick: () => { proxies.value = proxies.value.filter((_, current) => current !== index) } }, { default: () => labels.remove }),
          ])),
          h('div', { class: 'ok-save' }, [h(NButton, { type: 'primary', loading: busy.value === 'save', disabled: !dirty.value || !valid.value || Boolean(busy.value && busy.value !== 'save'), onClick: saveSettings }, { default: () => labels.save })]),
        ]),
      ])
    },
  })

  runtime.register('frp', {
    apiVersion: 1,
    component: Page,
    styles: [`
      .ok-page { display: grid; gap: 14px; }
      .ok-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .ok-heading h2 { margin: 0; font-size: 18px; }
      .ok-heading p { margin: 5px 0 0; color: var(--n-text-color-3, #888); max-width: 56ch; line-height: 1.45; }
      .ok-card { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--n-border-color, #444); border-radius: 8px; }
      .ok-status-title { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .ok-muted, .ok-card small { color: var(--n-text-color-3, #888); }
      .ok-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 13px; }
      .ok-grid > label { display: grid; gap: 7px; min-width: 0; }
      .ok-switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .ok-proxy { display: grid; gap: 10px; padding: 12px; border-radius: 7px; background: var(--n-color-modal, rgba(127,127,127,.08)); }
      .ok-save { display: flex; justify-content: flex-end; }
      @media (min-width: 720px) { .ok-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 719px) { .ok-heading { flex-direction: column; } }
    `],
  })
})()
