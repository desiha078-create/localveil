export const WORKBENCH_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>LocalVeil · 本地零信任工作台</title>
  <style>
    :root {
      --bg: #eef2f9;
      --surface: #ffffff;
      --surface-soft: #f7f9fd;
      --ink: #162033;
      --muted: #66758f;
      --line: #dfe6f2;
      --accent: #3157d5;
      --accent-deep: #203fae;
      --teal: #0f8f83;
      --success: #087f5b;
      --success-bg: #e6f6ee;
      --danger: #b42318;
      --danger-bg: #fdecea;
      --warn: #9a5b06;
      --warn-bg: #fff5df;
      --navy: #0b1530;
      --shadow: 0 18px 48px rgba(16, 32, 72, 0.09);
      --radius: 18px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      color: var(--ink);
      background:
        radial-gradient(900px 420px at 8% -10%, rgba(49, 87, 213, 0.16), transparent 65%),
        radial-gradient(760px 360px at 96% 0%, rgba(15, 143, 131, 0.12), transparent 60%),
        var(--bg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    button, input, textarea { font: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: not-allowed; opacity: 0.52; }
    .hidden { display: none !important; }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px;
      padding: 24px clamp(18px, 4vw, 54px);
      color: #f7fbff;
      background:
        radial-gradient(520px 220px at 82% 0%, rgba(46, 190, 170, 0.25), transparent 65%),
        linear-gradient(118deg, #091329 0%, #112750 56%, #123e4b 100%);
      box-shadow: 0 12px 32px rgba(6, 16, 40, 0.22);
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .mark {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: 14px;
      color: #061124;
      font-weight: 800;
      letter-spacing: 0.04em;
      background: linear-gradient(135deg, #8ff0de, #7ba5ff);
      box-shadow: 0 10px 24px rgba(76, 146, 255, 0.35);
    }
    .brand h1 { margin: 0; font-size: 21px; letter-spacing: 0.02em; }
    .brand p { margin: 2px 0 0; color: #b9c8e5; font-size: 13px; }
    .local-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 13px;
      border: 1px solid rgba(173, 205, 255, 0.28);
      border-radius: 999px;
      color: #d8e5ff;
      background: rgba(255, 255, 255, 0.06);
      font-size: 12.5px;
      white-space: nowrap;
    }
    .local-badge::before {
      content: "";
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #63e6c2;
      box-shadow: 0 0 0 4px rgba(99, 230, 194, 0.14);
    }
    main {
      width: min(1320px, calc(100% - 32px));
      margin: 26px auto 0;
      display: grid;
      gap: 20px;
    }
    .panel {
      background: var(--surface);
      border: 1px solid rgba(207, 220, 241, 0.86);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      padding: 20px;
    }
    .settings {
      display: grid;
      grid-template-columns: minmax(260px, 1.15fr) repeat(3, minmax(0, 1fr));
      gap: 16px;
      align-items: end;
    }
    .ask-fields { margin-bottom: 12px; }
    .field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .label { font-size: 12.5px; font-weight: 700; color: #44546f; letter-spacing: 0.02em; }
    .label small { font-weight: 500; color: #8996ad; margin-left: 4px; font-size: 11px; }
    .field input {
      width: 100%;
      height: 42px;
      padding: 0 12px;
      border: 1px solid #cfdbef;
      border-radius: 10px;
      background: #fbfdff;
      color: var(--ink);
      outline: none;
      transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    .field input:focus, textarea:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(49, 87, 213, 0.13);
    }
    .field input:disabled { background: #f1f4f9; color: #9aa7ba; }
    .field.inactive { opacity: 0.66; }
    .pack-switch {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      padding: 4px;
      border: 1px solid #d7e1f1;
      border-radius: 12px;
      background: #f2f6fc;
    }
    .pack-btn {
      min-height: 42px;
      border: 0;
      border-radius: 9px;
      color: #51617d;
      background: transparent;
      font-weight: 700;
      transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
    }
    .pack-btn small { display: block; font-weight: 500; font-size: 10.5px; opacity: 0.7; }
    .pack-btn:hover { color: var(--accent-deep); }
    .pack-btn.active {
      color: #fff;
      background: linear-gradient(135deg, var(--accent), var(--teal));
      box-shadow: 0 8px 16px rgba(49, 87, 213, 0.24);
    }
    .workspace {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .panel-head h2 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
    .hint { color: var(--muted); font-size: 12px; font-family: var(--mono); }
    .dropzone {
      display: flex;
      align-items: center;
      gap: 13px;
      padding: 16px;
      border: 1.5px dashed #b9c8e3;
      border-radius: 13px;
      background: linear-gradient(180deg, #fbfdff, #f4f8ff);
      transition: border-color 0.16s ease, background 0.16s ease, transform 0.16s ease;
      outline: none;
    }
    .dropzone:hover, .dropzone:focus-visible, .dropzone.drag {
      border-color: var(--accent);
      background: #edf3ff;
    }
    .dropzone.drag { transform: translateY(-1px); }
    .drop-icon {
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      flex: 0 0 auto;
      border-radius: 11px;
      color: var(--accent);
      background: #e3ebff;
      font-size: 21px;
      font-weight: 700;
    }
    .dropzone strong { display: block; font-size: 14px; }
    .dropzone span { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
    .or {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 13px 0 8px;
      color: #93a0b5;
      font-size: 11.5px;
    }
    .or::before, .or::after { content: ""; height: 1px; flex: 1; background: #e4ebf5; }
    textarea {
      width: 100%;
      min-height: 104px;
      resize: vertical;
      padding: 12px;
      border: 1px solid #cfdbef;
      border-radius: 11px;
      background: #fbfdff;
      color: var(--ink);
      outline: none;
      font-family: var(--mono);
      font-size: 12.5px;
      line-height: 1.55;
    }
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .primary, .secondary {
      border: 0;
      border-radius: 10px;
      padding: 10px 16px;
      font-weight: 700;
      font-size: 13.5px;
      transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
    }
    .primary {
      color: #fff;
      background: linear-gradient(135deg, var(--accent-deep), var(--accent));
      box-shadow: 0 8px 18px rgba(35, 71, 184, 0.22);
    }
    .primary:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 11px 22px rgba(35, 71, 184, 0.28); }
    .secondary {
      color: #274371;
      background: #edf3ff;
      border: 1px solid #c9d8f6;
    }
    .secondary:hover:not(:disabled) { background: #e2ecff; }
    .file-chip {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      padding: 6px 10px;
      border-radius: 999px;
      color: #245064;
      background: #e8f7f4;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .alert {
      margin-top: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 13px;
      background: var(--danger-bg);
      color: var(--danger);
      border: 1px solid #f7c8c3;
    }
    .result { margin-top: 16px; border-top: 1px solid #e6edf7; padding-top: 15px; }
    .result-head { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; }
    .status {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 64px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.04em;
      white-space: nowrap;
    }
    .status.passed { color: var(--success); background: var(--success-bg); }
    .status.blocked, .status.failed { color: var(--danger); background: var(--danger-bg); }
    .status.neutral { color: #52627c; background: #edf2f9; }
    .status.small { min-width: 0; padding: 3px 8px; font-size: 10.5px; }
    .meta { color: var(--muted); font-size: 12.5px; }
    .chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 11px; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 9px;
      border-radius: 8px;
      background: #f0f5ff;
      color: #31528c;
      font-size: 12px;
    }
    .chip strong { font-weight: 800; letter-spacing: 0.03em; }
    .chip.muted-chip { background: #f2f5f9; color: #7b899e; }
    .chip.warn-chip { background: var(--warn-bg); color: var(--warn); }
    .chip.bad-chip { background: var(--danger-bg); color: var(--danger); }
    .violations, .checks {
      margin: 11px 0 0;
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 12.5px;
      background: #fff7f5;
      color: #8f2b22;
      border: 1px solid #f4d1cb;
    }
    .violations ul { margin: 6px 0 0; padding-left: 18px; }
    .violations li { margin: 3px 0; word-break: break-word; }
    .checks { background: #f4f8ff; color: #31528c; border-color: #d6e2fa; }
    .preview {
      margin: 12px 0 0;
      padding: 13px;
      max-height: 260px;
      overflow: auto;
      border-radius: 11px;
      background: #0d1a31;
      color: #dce8ff;
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.6;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .download-row { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
    .download-note { color: #93a0b5; font-size: 11.5px; }
    .audit-actions { display: flex; flex-wrap: wrap; gap: 9px; }
    .audit-summary {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      padding: 11px 13px;
      margin-bottom: 11px;
      border-radius: 11px;
      background: var(--surface-soft);
      border: 1px solid #e4ebf5;
    }
    .table-wrap { overflow-x: auto; border: 1px solid #e2e9f4; border-radius: 12px; }
    table { width: 100%; border-collapse: collapse; min-width: 860px; font-size: 12.5px; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid #eaf0f8; white-space: nowrap; }
    th { color: #5c6d87; background: #f5f8fd; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:hover { background: #fafcff; }
    td .hash { color: #546784; font-family: var(--mono); font-size: 11.5px; }
    td.empty { color: #8b98ad; text-align: center; padding: 22px; }
    #auditError { margin-top: 11px; }
    footer {
      width: min(1320px, calc(100% - 32px));
      margin: 18px auto 30px;
      color: #8291a8;
      font-size: 12px;
      text-align: center;
    }
    @media (max-width: 1040px) {
      .settings { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 900px) {
      .workspace { grid-template-columns: 1fr; }
    }
    @media (max-width: 620px) {
      .settings { grid-template-columns: 1fr; }
      .topbar { padding: 20px 16px; }
      main { width: min(100% - 20px, 1320px); margin-top: 15px; }
      .panel { padding: 15px; border-radius: 15px; }
      .brand h1 { font-size: 18px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="mark">LV</div>
      <div>
        <h1>LocalVeil</h1>
        <p>本地零信任脱敏工作台</p>
      </div>
    </div>
    <span class="local-badge">仅监听 127.0.0.1 · 离线可用</span>
  </header>

  <main>
    <section class="panel settings" aria-label="工作台设置">
      <div class="field">
        <span class="label">规则包</span>
        <div class="pack-switch" id="packSwitch" role="group" aria-label="选择行业规则包">
          <button type="button" class="pack-btn active" data-pack="dev" aria-pressed="true">研发<small>dev</small></button>
          <button type="button" class="pack-btn" data-pack="legal" aria-pressed="false">律所<small>legal</small></button>
          <button type="button" class="pack-btn" data-pack="finance" aria-pressed="false">财务<small>finance</small></button>
        </div>
      </div>
      <label class="field" for="caseInput">
        <span class="label">Case ID</span>
        <input id="caseInput" autocomplete="off" spellcheck="false" placeholder="case-xxxxxxxx">
      </label>
      <label class="field" for="partyInput">
        <span class="label">自定义主体名单 <small>逗号分隔</small></span>
        <input id="partyInput" autocomplete="off" spellcheck="false" placeholder="内部服务名或私有域名">
      </label>
      <label class="field" id="amountField" for="amountInput">
        <span class="label">财务金额列名 <small>仅财务 XLSX</small></span>
        <input id="amountInput" autocomplete="off" spellcheck="false" placeholder="金额,收入,成本">
      </label>
    </section>

    <div class="workspace">
      <section class="panel" aria-labelledby="redactTitle">
        <div class="panel-head">
          <h2 id="redactTitle">脱敏区</h2>
          <span class="hint">redact → gate</span>
        </div>
        <div class="dropzone" id="redactDrop" role="button" tabindex="0" aria-label="上传或拖拽待脱敏文件">
          <div class="drop-icon">⇧</div>
          <div>
            <strong>上传或拖拽文件</strong>
            <span>.log / .txt / .sql / .md / .docx / .xlsx</span>
          </div>
          <input type="file" id="redactFile" accept=".log,.txt,.sql,.md,.docx,.xlsx" hidden>
        </div>
        <div class="or">或粘贴文本 / 日志</div>
        <textarea id="redactText" spellcheck="false" aria-label="待脱敏文本" placeholder="粘贴日志、SQL、合同片段或其他待发送给 AI 的文本…"></textarea>
        <div class="actions">
          <button type="button" class="primary" id="redactBtn">执行脱敏</button>
          <span class="file-chip hidden" id="redactFileChip"></span>
        </div>
        <div class="alert hidden" id="redactError" role="alert"></div>
        <div class="result hidden" id="redactResult">
          <div class="result-head">
            <span class="status neutral" id="redactStatus" role="status" aria-live="polite">PENDING</span>
            <span class="meta" id="redactMeta"></span>
          </div>
          <div class="chips" id="redactCounts"></div>
          <div class="violations hidden" id="redactViolations"></div>
          <pre class="preview" id="redactPreview"></pre>
          <div class="download-row">
            <button type="button" class="secondary" id="redactDownload" disabled>下载脱敏文件</button>
            <span class="download-note">文件只在本机生成，不发起外部请求</span>
          </div>
        </div>
      </section>

      <section class="panel" aria-labelledby="restoreTitle">
        <div class="panel-head">
          <h2 id="restoreTitle">还原区</h2>
          <span class="hint">vault → rehydrate</span>
        </div>
        <div class="dropzone" id="restoreDrop" role="button" tabindex="0" aria-label="上传 AI 修改后的文件">
          <div class="drop-icon">↩</div>
          <div>
            <strong>上传 AI 修改后的脱敏文件</strong>
            <span>或粘贴包含占位符的 AI 回复文本</span>
          </div>
          <input type="file" id="restoreFile" accept=".log,.txt,.sql,.md,.docx,.xlsx" hidden>
        </div>
        <div class="or">或粘贴 AI 回复文本</div>
        <textarea id="restoreText" spellcheck="false" aria-label="AI 回复文本" placeholder="粘贴含 [ORG_A] 等占位符的 AI 回复；将使用同一 Case ID 的本地加密 Vault 还原…"></textarea>
        <div class="actions">
          <button type="button" class="primary" id="restoreBtn">一键还原</button>
          <span class="file-chip hidden" id="restoreFileChip"></span>
        </div>
        <div class="alert hidden" id="restoreError" role="alert"></div>
        <div class="result hidden" id="restoreResult">
          <div class="result-head">
            <span class="status neutral" id="restoreStatus" role="status" aria-live="polite">PENDING</span>
            <span class="meta" id="restoreMeta"></span>
          </div>
          <div id="restoreDetails"></div>
          <pre class="preview" id="restorePreview"></pre>
          <div class="download-row">
            <button type="button" class="secondary" id="restoreDownload" disabled>下载还原文件</button>
            <span class="download-note">还原使用本地加密 Vault；财务 XLSX 同时校验守恒</span>
          </div>
        </div>
      </section>
    </div>

    <section class="panel" aria-labelledby="askTitle">
      <div class="panel-head">
        <h2 id="askTitle">AI 问询</h2>
        <span class="hint">gate → model → rehydrate</span>
      </div>
      <div class="settings ask-fields">
        <label class="field" for="askPrompt">
          <span class="label">提示词</span>
          <input id="askPrompt" autocomplete="off" spellcheck="false" value="请审查以上内容的风险">
        </label>
        <label class="field" for="askEndpoint">
          <span class="label">模型端点 <small>OpenAI-compatible</small></span>
          <input id="askEndpoint" autocomplete="off" spellcheck="false" value="http://127.0.0.1:11434/v1">
        </label>
        <label class="field" for="askModel">
          <span class="label">模型</span>
          <input id="askModel" autocomplete="off" spellcheck="false" value="qwen2.5">
        </label>
        <label class="field" for="askApiKey">
          <span class="label">API Key <small>可选，仅本次使用</small></span>
          <input id="askApiKey" type="password" autocomplete="off" spellcheck="false" placeholder="留空表示本地 Ollama">
        </label>
      </div>
      <div class="actions">
        <input type="file" id="askFile" accept=".log,.txt,.sql,.md,.docx,.xlsx" aria-label="上传用于 AI 问询的文件">
        <span class="file-chip hidden" id="askFileChip"></span>
      </div>
      <textarea id="askText" spellcheck="false" aria-label="待 AI 问询文本" placeholder="上传文件或粘贴文本；先由本地门禁确认无敏感原文泄漏，再调用模型…"></textarea>
      <div class="actions">
        <button type="button" class="primary" id="askBtn">先门禁，再问 AI</button>
      </div>
      <div class="alert hidden" id="askError" role="alert"></div>
      <div class="result hidden" id="askResult">
        <div class="result-head">
          <span class="status neutral" id="askStatus" role="status" aria-live="polite">PENDING</span>
          <span class="meta" id="askMeta"></span>
        </div>
        <div class="violations hidden" id="askViolations"></div>
        <pre class="preview" id="askPreview"></pre>
      </div>
    </section>

    <section class="panel" aria-labelledby="auditTitle">
      <div class="panel-head">
        <h2 id="auditTitle">审计面板</h2>
        <div class="audit-actions">
          <button type="button" class="secondary" id="auditRefresh">刷新</button>
          <button type="button" class="primary" id="auditVerify">校验哈希链完整性</button>
        </div>
      </div>
      <div class="audit-summary">
        <span class="status neutral" id="chainStatus" role="status" aria-live="polite">未校验</span>
        <span class="meta" id="auditMeta">正在读取本地审计日志…</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>时间</th>
              <th>Case</th>
              <th>门禁</th>
              <th>实体统计</th>
              <th>Entry hash</th>
            </tr>
          </thead>
          <tbody id="auditRows">
            <tr><td colspan="6" class="empty">暂无审计记录</td></tr>
          </tbody>
        </table>
      </div>
      <div class="alert hidden" id="auditError" role="alert"></div>
    </section>
  </main>

  <footer>LocalVeil · 数据仅在本机加密保存 · 页面不加载任何外部脚本、样式或字体</footer>

  <script>
    (function () {
      'use strict';

      var SETTINGS_KEY = 'localveil-workbench-settings';
      var state = {
        pack: 'dev',
        redactFile: null,
        restoreFile: null,
        askFile: null,
        redactDownload: null,
        restoreDownload: null
      };

      function $(id) { return document.getElementById(id); }
      function packButtons() { return Array.prototype.slice.call(document.querySelectorAll('.pack-btn')); }

      var caseInput = $('caseInput');
      var partyInput = $('partyInput');
      var amountInput = $('amountInput');
      var amountField = $('amountField');
      var redactText = $('redactText');
      var restoreText = $('restoreText');
      var redactFileInput = $('redactFile');
      var restoreFileInput = $('restoreFile');
      var redactFileChip = $('redactFileChip');
      var restoreFileChip = $('restoreFileChip');
      var redactBtn = $('redactBtn');
      var restoreBtn = $('restoreBtn');
      var redactDownload = $('redactDownload');
      var restoreDownload = $('restoreDownload');
      var redactError = $('redactError');
      var restoreError = $('restoreError');
      var redactResult = $('redactResult');
      var restoreResult = $('restoreResult');
      var redactStatus = $('redactStatus');
      var restoreStatus = $('restoreStatus');
      var redactMeta = $('redactMeta');
      var restoreMeta = $('restoreMeta');
      var redactCounts = $('redactCounts');
      var redactViolations = $('redactViolations');
      var redactPreview = $('redactPreview');
      var restoreDetails = $('restoreDetails');
      var restorePreview = $('restorePreview');
      var chainStatus = $('chainStatus');
      var auditMeta = $('auditMeta');
      var auditRows = $('auditRows');
      var auditError = $('auditError');
      var auditRefresh = $('auditRefresh');
      var auditVerify = $('auditVerify');
      var askText = $('askText');
      var askFileInput = $('askFile');
      var askFileChip = $('askFileChip');
      var askPrompt = $('askPrompt');
      var askEndpoint = $('askEndpoint');
      var askModel = $('askModel');
      var askApiKey = $('askApiKey');
      var askBtn = $('askBtn');
      var askError = $('askError');
      var askResult = $('askResult');
      var askStatus = $('askStatus');
      var askMeta = $('askMeta');
      var askViolations = $('askViolations');
      var askPreview = $('askPreview');

      function saveSettings() {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify({
            pack: state.pack,
            caseId: caseInput.value,
            party: partyInput.value,
            amount: amountInput.value
          }));
        } catch (error) {
          // Storage can be unavailable in hardened browser profiles.
        }
      }

      function applyPack(pack, persist) {
        if (pack !== 'dev' && pack !== 'legal' && pack !== 'finance') {
          pack = 'dev';
        }
        state.pack = pack;
        packButtons().forEach(function (button) {
          var active = button.getAttribute('data-pack') === pack;
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        amountInput.disabled = pack !== 'finance';
        amountField.classList.toggle('inactive', pack !== 'finance');
        if (pack === 'dev') {
          partyInput.placeholder = '内部服务名或私有域名，如 billing-api,*.corp.internal';
        } else if (pack === 'legal') {
          partyInput.placeholder = '当事人全称，如 北京星河科技有限公司,张伟';
        } else {
          partyInput.placeholder = '供应商全称，如 北京星河科技有限公司';
        }
        if (persist) {
          saveSettings();
        }
      }

      function loadSettings() {
        try {
          var raw = localStorage.getItem(SETTINGS_KEY);
          if (!raw) {
            return;
          }
          var saved = JSON.parse(raw);
          if (!saved || typeof saved !== 'object') {
            return;
          }
          if (typeof saved.pack === 'string') {
            applyPack(saved.pack, false);
          }
          if (typeof saved.caseId === 'string' && saved.caseId.trim().length > 0) {
            caseInput.value = saved.caseId.trim();
          }
          if (typeof saved.party === 'string') {
            partyInput.value = saved.party;
          }
          if (typeof saved.amount === 'string') {
            amountInput.value = saved.amount;
          }
        } catch (error) {
          // Ignore malformed local settings.
        }
      }

      function splitList(value) {
        var result = [];
        var seen = {};
        String(value || '').split(/[,，\n]/).forEach(function (piece) {
          var trimmed = piece.trim();
          if (trimmed.length > 0 && !seen[trimmed]) {
            seen[trimmed] = true;
            result.push(trimmed);
          }
        });
        return result;
      }

      function setStatus(element, text, kind) {
        element.textContent = text;
        element.className = 'status ' + kind;
      }

      function setBusy(button, busy, busyText) {
        if (busy) {
          if (!button.dataset.originalText) {
            button.dataset.originalText = button.textContent;
          }
          if (busyText) {
            button.textContent = busyText;
          }
          button.disabled = true;
        } else {
          if (button.dataset.originalText) {
            button.textContent = button.dataset.originalText;
          }
          button.disabled = false;
        }
      }

      function showError(element, message) {
        element.textContent = message;
        element.classList.remove('hidden');
      }

      function clearError(element) {
        element.textContent = '';
        element.classList.add('hidden');
      }

      function fileToBase64(file) {
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () {
            var result = String(reader.result || '');
            var comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : result);
          };
          reader.onerror = function () {
            reject(reader.error || new Error('读取文件失败'));
          };
          reader.readAsDataURL(file);
        });
      }

      function triggerDownload(download) {
        if (!download || !download.base64) {
          return;
        }
        var binary = atob(download.base64);
        var bytes = new Uint8Array(binary.length);
        for (var index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        var blob = new Blob([bytes], { type: download.mimeType || 'application/octet-stream' });
        var url = URL.createObjectURL(blob);
        var anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = download.fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }

      function postJson(path, payload) {
        return fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function (response) {
          return response.json().catch(function () { return null; }).then(function (data) {
            if (!response.ok) {
              throw new Error(data && data.error ? data.error : '请求失败（HTTP ' + response.status + '）');
            }
            return data;
          });
        });
      }

      function getJson(path) {
        return fetch(path, { cache: 'no-store' }).then(function (response) {
          return response.json().catch(function () { return null; }).then(function (data) {
            if (!response.ok) {
              throw new Error(data && data.error ? data.error : '请求失败（HTTP ' + response.status + '）');
            }
            return data;
          });
        });
      }

      function renderEntityChips(container, counts) {
        container.textContent = '';
        var keys = counts ? Object.keys(counts) : [];
        if (keys.length === 0) {
          var empty = document.createElement('span');
          empty.className = 'chip muted-chip';
          empty.textContent = '未发现敏感实体';
          container.appendChild(empty);
          return;
        }
        keys.forEach(function (key) {
          var chip = document.createElement('span');
          chip.className = 'chip';
          var strong = document.createElement('strong');
          strong.textContent = key;
          chip.appendChild(strong);
          chip.appendChild(document.createTextNode(' × ' + counts[key]));
          container.appendChild(chip);
        });
      }

      function configureDropzone(zone, input, onFile) {
        zone.addEventListener('click', function () { input.click(); });
        zone.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            input.click();
          }
        });
        ['dragenter', 'dragover'].forEach(function (name) {
          zone.addEventListener(name, function (event) {
            event.preventDefault();
            zone.classList.add('drag');
          });
        });
        ['dragleave', 'drop'].forEach(function (name) {
          zone.addEventListener(name, function (event) {
            event.preventDefault();
            zone.classList.remove('drag');
          });
        });
        zone.addEventListener('drop', function (event) {
          var files = event.dataTransfer && event.dataTransfer.files;
          if (files && files.length > 0) {
            onFile(files[0]);
          }
        });
        input.addEventListener('change', function () {
          if (input.files && input.files.length > 0) {
            onFile(input.files[0]);
          }
          input.value = '';
        });
      }

      function selectRedactFile(file) {
        state.redactFile = file;
        redactText.value = '';
        redactFileChip.textContent = file.name;
        redactFileChip.classList.remove('hidden');
        clearError(redactError);
      }

      function selectRestoreFile(file) {
        state.restoreFile = file;
        restoreText.value = '';
        restoreFileChip.textContent = file.name;
        restoreFileChip.classList.remove('hidden');
        clearError(restoreError);
      }

      function selectAskFile(file) {
        state.askFile = file;
        askText.value = '';
        askFileChip.textContent = file.name;
        askFileChip.classList.remove('hidden');
        clearError(askError);
      }

      function resetRedactResult() {
        state.redactDownload = null;
        redactDownload.disabled = true;
        redactResult.classList.add('hidden');
        redactPreview.textContent = '';
        redactViolations.textContent = '';
        redactViolations.classList.add('hidden');
        redactCounts.textContent = '';
        redactMeta.textContent = '';
      }

      function resetRestoreResult() {
        state.restoreDownload = null;
        restoreDownload.disabled = true;
        restoreResult.classList.add('hidden');
        restorePreview.textContent = '';
        restoreDetails.textContent = '';
        restoreMeta.textContent = '';
      }

      function resetAskResult() {
        askResult.classList.add('hidden');
        askPreview.textContent = '';
        askViolations.textContent = '';
        askViolations.classList.add('hidden');
        askMeta.textContent = '';
      }

      function renderRedaction(data) {
        var passed = Boolean(data && data.gatePassed);
        setStatus(redactStatus, passed ? 'PASS' : 'BLOCKED', passed ? 'passed' : 'blocked');
        redactMeta.textContent = data.fileName + ' → ' + data.outputFileName + ' · ' + data.redactionCount + ' 处脱敏';
        renderEntityChips(redactCounts, data.entityCounts || {});
        redactViolations.textContent = '';
        if (data.violations && data.violations.length > 0) {
          var title = document.createElement('strong');
          title.textContent = '门禁拦截摘要（敏感内容已掩码）';
          redactViolations.appendChild(title);
          var list = document.createElement('ul');
          data.violations.forEach(function (violation) {
            var item = document.createElement('li');
            item.textContent = '[' + violation.code + '] ' + violation.message + ' · ' + violation.snippet;
            list.appendChild(item);
          });
          redactViolations.appendChild(list);
          redactViolations.classList.remove('hidden');
        } else {
          redactViolations.classList.add('hidden');
        }
        redactPreview.textContent = data.preview && data.preview.length > 0 ? data.preview : '（空文本）';
        state.redactDownload = passed && data.outputBase64 ? {
          base64: data.outputBase64,
          fileName: data.outputFileName,
          mimeType: data.mimeType
        } : null;
        redactDownload.disabled = !state.redactDownload;
        redactResult.classList.remove('hidden');
      }

      function renderRestoration(data) {
        var passed = Boolean(data && data.checksPassed);
        setStatus(restoreStatus, passed ? 'RESTORED' : 'FAILED', passed ? 'passed' : 'failed');
        restoreMeta.textContent = data.fileName + ' → ' + data.outputFileName;
        restoreDetails.textContent = '';

        var entityBox = document.createElement('div');
        entityBox.className = 'chips';
        renderEntityChips(entityBox, data.entityCounts || {});
        restoreDetails.appendChild(entityBox);

        if (data.unresolvedPlaceholders && data.unresolvedPlaceholders.length > 0) {
          var unresolvedBox = document.createElement('div');
          unresolvedBox.className = 'checks';
          unresolvedBox.textContent = '未解析占位符：' + data.unresolvedPlaceholders.join('、');
          restoreDetails.appendChild(unresolvedBox);
        }

        if (data.conservation) {
          var conservationBox = document.createElement('div');
          conservationBox.className = 'checks';
          var summary = document.createElement('strong');
          summary.textContent = '财务守恒：' + (data.conservation.valid ? 'PASS' : 'FAIL');
          conservationBox.appendChild(summary);
          var chips = document.createElement('div');
          chips.className = 'chips';
          (data.conservation.columns || []).forEach(function (column) {
            var chip = document.createElement('span');
            chip.className = 'chip ' + (column.check && column.check.valid ? '' : 'bad-chip');
            chip.textContent = column.sheetName + '!' + column.columnLetter + ' ' + (column.check && column.check.valid ? '守恒' : '失衡');
            chips.appendChild(chip);
          });
          conservationBox.appendChild(chips);
          if (data.conservation.issues && data.conservation.issues.length > 0) {
            var issueList = document.createElement('ul');
            data.conservation.issues.forEach(function (issue) {
              var item = document.createElement('li');
              item.textContent = issue;
              issueList.appendChild(item);
            });
            conservationBox.appendChild(issueList);
          }
          restoreDetails.appendChild(conservationBox);
        }

        restorePreview.textContent = data.preview && data.preview.length > 0 ? data.preview : '（空文本）';
        state.restoreDownload = passed && data.outputBase64 ? {
          base64: data.outputBase64,
          fileName: data.outputFileName,
          mimeType: data.mimeType
        } : null;
        restoreDownload.disabled = !state.restoreDownload;
        restoreResult.classList.remove('hidden');
      }

      async function runRedact() {
        var caseId = caseInput.value.trim();
        clearError(redactError);
        if (!caseId) {
          showError(redactError, '请填写 Case ID。');
          return;
        }
        if (!state.redactFile && redactText.value.length === 0) {
          showError(redactError, '请上传文件或粘贴待脱敏文本。');
          return;
        }
        resetRedactResult();
        setBusy(redactBtn, true, '脱敏中…');
        try {
          var payload = {
            pack: state.pack,
            caseId: caseId,
            partyNames: splitList(partyInput.value),
            amountColumns: splitList(amountInput.value)
          };
          if (state.redactFile) {
            payload.fileName = state.redactFile.name;
            payload.contentBase64 = await fileToBase64(state.redactFile);
          } else {
            payload.fileName = 'pasted.txt';
            payload.text = redactText.value;
          }
          var data = await postJson('/api/redact', payload);
          renderRedaction(data);
          saveSettings();
          await refreshAudit();
        } catch (error) {
          showError(redactError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(redactBtn, false);
        }
      }

      async function runRestore() {
        var caseId = caseInput.value.trim();
        clearError(restoreError);
        if (!caseId) {
          showError(restoreError, '请填写需要还原的 Case ID。');
          return;
        }
        if (!state.restoreFile && restoreText.value.length === 0) {
          showError(restoreError, '请上传脱敏文件或粘贴包含占位符的 AI 回复。');
          return;
        }
        resetRestoreResult();
        setBusy(restoreBtn, true, '还原中…');
        try {
          var payload = { pack: state.pack, caseId: caseId };
          if (state.restoreFile) {
            payload.fileName = state.restoreFile.name;
            payload.contentBase64 = await fileToBase64(state.restoreFile);
          } else {
            payload.fileName = 'ai-reply.txt';
            payload.text = restoreText.value;
          }
          var data = await postJson('/api/rehydrate', payload);
          renderRestoration(data);
          saveSettings();
          await refreshAudit();
        } catch (error) {
          showError(restoreError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(restoreBtn, false);
        }
      }

      function renderAsk(data) {
        var passed = Boolean(data && data.gatePassed && data.answer !== null);
        setStatus(askStatus, passed ? 'COMPLETED' : 'BLOCKED', passed ? 'passed' : 'blocked');
        askMeta.textContent =
          data.fileName + ' · ' + data.kind + ' · ' + data.pack +
          (data.httpStatus ? ' · HTTP ' + data.httpStatus : '');
        askViolations.textContent = '';
        if (data.violations && data.violations.length > 0) {
          var title = document.createElement('strong');
          title.textContent = '门禁拦截摘要（敏感内容已掩码，未调用模型）';
          askViolations.appendChild(title);
          var list = document.createElement('ul');
          data.violations.forEach(function (violation) {
            var item = document.createElement('li');
            item.textContent = '[' + violation.code + '] ' + violation.message + ' · ' + violation.snippet;
            list.appendChild(item);
          });
          askViolations.appendChild(list);
          askViolations.classList.remove('hidden');
        } else {
          askViolations.classList.add('hidden');
        }
        askPreview.textContent = passed
          ? data.answer
          : '门禁未通过，未向模型端点发送任何内容。';
        askResult.classList.remove('hidden');
      }

      async function runAsk() {
        var caseId = caseInput.value.trim();
        var prompt = askPrompt.value.trim();
        var endpoint = askEndpoint.value.trim();
        var model = askModel.value.trim();
        clearError(askError);
        if (!caseId) {
          showError(askError, '请填写 Case ID。');
          return;
        }
        if (!prompt) {
          showError(askError, '请填写提示词。');
          return;
        }
        if (!endpoint || !model) {
          showError(askError, '请填写模型端点与模型名。');
          return;
        }
        if (!state.askFile && askText.value.length === 0) {
          showError(askError, '请上传文件或粘贴待问询文本。');
          return;
        }
        resetAskResult();
        setBusy(askBtn, true, '门禁与模型调用中…');
        try {
          var payload = {
            pack: state.pack,
            caseId: caseId,
            prompt: prompt,
            endpoint: endpoint,
            model: model,
            partyNames: splitList(partyInput.value)
          };
          var apiKey = askApiKey.value.trim();
          if (apiKey) {
            payload.apiKey = apiKey;
          }
          if (state.askFile) {
            payload.fileName = state.askFile.name;
            payload.contentBase64 = await fileToBase64(state.askFile);
          } else {
            payload.fileName = 'pasted.txt';
            payload.text = askText.value;
          }
          var data = await postJson('/api/ask', payload);
          renderAsk(data);
          saveSettings();
          await refreshAudit();
        } catch (error) {
          showError(askError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(askBtn, false);
        }
      }

      function formatTimestamp(value) {
        var date = new Date(value);
        if (isNaN(date.getTime())) {
          return String(value);
        }
        return date.toLocaleString();
      }

      function formatCounts(counts) {
        if (!counts) {
          return '—';
        }
        var parts = Object.keys(counts).map(function (key) { return key + '×' + counts[key]; });
        return parts.length > 0 ? parts.join(' · ') : '—';
      }

      function renderAuditEntries(entries) {
        auditRows.textContent = '';
        if (!entries || entries.length === 0) {
          var emptyRow = document.createElement('tr');
          var emptyCell = document.createElement('td');
          emptyCell.colSpan = 6;
          emptyCell.className = 'empty';
          emptyCell.textContent = '暂无审计记录';
          emptyRow.appendChild(emptyCell);
          auditRows.appendChild(emptyRow);
          return;
        }
        entries.forEach(function (entry) {
          var row = document.createElement('tr');
          var sequence = document.createElement('td');
          sequence.textContent = String(entry.sequence);
          row.appendChild(sequence);

          var time = document.createElement('td');
          time.textContent = formatTimestamp(entry.timestamp);
          row.appendChild(time);

          var caseCell = document.createElement('td');
          caseCell.textContent = entry.caseId;
          row.appendChild(caseCell);

          var gateCell = document.createElement('td');
          var gateBadge = document.createElement('span');
          setStatus(gateBadge, entry.gatePassed ? 'PASS' : 'BLOCKED', 'small ' + (entry.gatePassed ? 'passed' : 'blocked'));
          gateCell.appendChild(gateBadge);
          row.appendChild(gateCell);

          var counts = document.createElement('td');
          counts.textContent = formatCounts(entry.entityCounts);
          row.appendChild(counts);

          var hashCell = document.createElement('td');
          var hash = document.createElement('span');
          hash.className = 'hash';
          hash.textContent = String(entry.entryHash).slice(0, 16) + '…';
          hash.title = 'input: ' + entry.inputSha256 + '\noutput: ' + entry.outputSha256 + '\nentry: ' + entry.entryHash;
          hashCell.appendChild(hash);
          row.appendChild(hashCell);

          auditRows.appendChild(row);
        });
      }

      function updateChain(verification, entryCount) {
        if (!verification) {
          setStatus(chainStatus, '未校验', 'neutral');
          auditMeta.textContent = '';
          return;
        }
        if (verification.intact) {
          setStatus(chainStatus, 'INTACT', 'passed');
          auditMeta.textContent = entryCount + ' 条记录 · 哈希链完整';
        } else {
          setStatus(chainStatus, 'BROKEN @ #' + verification.brokenAtSequence, 'blocked');
          auditMeta.textContent = entryCount + ' 条记录 · 哈希链在第 ' + verification.brokenAtSequence + ' 条断裂';
        }
      }

      async function refreshAudit() {
        try {
          var data = await getJson('/api/audit');
          clearError(auditError);
          renderAuditEntries(data.entries || []);
          updateChain(data.verification, data.entryCount != null ? data.entryCount : (data.entries || []).length);
        } catch (error) {
          showError(auditError, error && error.message ? error.message : String(error));
        }
      }

      async function verifyAudit() {
        clearError(auditError);
        setBusy(auditVerify, true, '校验中…');
        try {
          var data = await getJson('/api/audit/verify');
          updateChain({ intact: data.intact, brokenAtSequence: data.brokenAtSequence }, data.entryCount);
          await refreshAudit();
        } catch (error) {
          showError(auditError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(auditVerify, false);
        }
      }

      packButtons().forEach(function (button) {
        button.addEventListener('click', function () {
          applyPack(button.getAttribute('data-pack'), true);
        });
      });
      caseInput.addEventListener('input', saveSettings);
      partyInput.addEventListener('input', saveSettings);
      amountInput.addEventListener('input', saveSettings);

      configureDropzone($('redactDrop'), redactFileInput, selectRedactFile);
      configureDropzone($('restoreDrop'), restoreFileInput, selectRestoreFile);

      redactText.addEventListener('input', function () {
        if (redactText.value.length > 0 && state.redactFile) {
          state.redactFile = null;
          redactFileChip.classList.add('hidden');
          redactFileChip.textContent = '';
        }
      });
      restoreText.addEventListener('input', function () {
        if (restoreText.value.length > 0 && state.restoreFile) {
          state.restoreFile = null;
          restoreFileChip.classList.add('hidden');
          restoreFileChip.textContent = '';
        }
      });
      askFileInput.addEventListener('change', function () {
        if (askFileInput.files && askFileInput.files.length > 0) {
          selectAskFile(askFileInput.files[0]);
        }
        askFileInput.value = '';
      });
      askText.addEventListener('input', function () {
        if (askText.value.length > 0 && state.askFile) {
          state.askFile = null;
          askFileChip.classList.add('hidden');
          askFileChip.textContent = '';
        }
      });

      redactBtn.addEventListener('click', runRedact);
      restoreBtn.addEventListener('click', runRestore);
      askBtn.addEventListener('click', runAsk);
      redactDownload.addEventListener('click', function () { triggerDownload(state.redactDownload); });
      restoreDownload.addEventListener('click', function () { triggerDownload(state.restoreDownload); });

      auditRefresh.addEventListener('click', function () {
        setBusy(auditRefresh, true, '刷新中…');
        refreshAudit().finally(function () { setBusy(auditRefresh, false); });
      });
      auditVerify.addEventListener('click', verifyAudit);

      loadSettings();
      if (!caseInput.value.trim()) {
        caseInput.value = 'case-' + Math.random().toString(16).slice(2, 10);
      }
      applyPack(state.pack, false);
      saveSettings();
      refreshAudit();
    })();
  </script>
</body>
</html>`;
