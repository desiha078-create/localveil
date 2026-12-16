export const WORKBENCH_HTML = String.raw`<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>LocalVeil · 本地零信任工作台</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #F8FAFC;
      --surface: #FFFFFF;
      --surface-2: #F1F5F9;
      --surface-3: #E2E8F0;
      --border: #E2E8F0;
      --border-strong: #CBD5E1;
      --text: #0F172A;
      --text-2: #475569;
      --text-3: #64748B;
      --accent: #2563EB;
      --accent-hover: #1D4ED8;
      --accent-soft: #EFF6FF;
      --accent-border: #BFDBFE;
      --accent-ring: rgba(37, 99, 235, 0.14);
      --primary-bg: #2563EB;
      --primary-hover: #1D4ED8;
      --primary-text: #FFFFFF;
      --success: #047857;
      --success-soft: #ECFDF5;
      --success-border: #A7F3D0;
      --danger: #BE123C;
      --danger-soft: #FFF1F2;
      --danger-border: #FECDD3;
      --warning: #B45309;
      --warning-soft: #FFFBEB;
      --warning-border: #FDE68A;
      --shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.03);
      --shadow-md: 0 18px 50px rgba(15, 23, 42, 0.12);
      --topbar-bg: rgba(255, 255, 255, 0.82);
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      --radius: 10px;
      --radius-lg: 12px;
      --token-org-bg: #EFF6FF;
      --token-org-fg: #1D4ED8;
      --token-org-border: #BFDBFE;
      --token-person-bg: #F5F3FF;
      --token-person-fg: #6D28D9;
      --token-person-border: #DDD6FE;
      --token-secret-bg: #FFF1F2;
      --token-secret-fg: #BE123C;
      --token-secret-border: #FECDD3;
      --token-net-bg: #ECFEFF;
      --token-net-fg: #0E7490;
      --token-net-border: #A5F3FC;
      --token-gov-bg: #FFFBEB;
      --token-gov-fg: #B45309;
      --token-gov-border: #FDE68A;
      --token-account-bg: #EEF2FF;
      --token-account-fg: #4338CA;
      --token-account-border: #C7D2FE;
      --token-amount-bg: #ECFDF5;
      --token-amount-fg: #047857;
      --token-amount-border: #A7F3D0;
    }

    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0B0F19;
      --surface: #111827;
      --surface-2: #151F2E;
      --surface-3: #1E293B;
      --border: #1E293B;
      --border-strong: #334155;
      --text: #E2E8F0;
      --text-2: #A8B4C8;
      --text-3: #7C8BA1;
      --accent: #60A5FA;
      --accent-hover: #93C5FD;
      --accent-soft: rgba(59, 130, 246, 0.12);
      --accent-border: rgba(96, 165, 250, 0.34);
      --accent-ring: rgba(96, 165, 250, 0.16);
      --primary-bg: #2563EB;
      --primary-hover: #3B82F6;
      --primary-text: #FFFFFF;
      --success: #34D399;
      --success-soft: rgba(16, 185, 129, 0.12);
      --success-border: rgba(52, 211, 153, 0.28);
      --danger: #FB7185;
      --danger-soft: rgba(244, 63, 94, 0.12);
      --danger-border: rgba(251, 113, 133, 0.28);
      --warning: #FBBF24;
      --warning-soft: rgba(245, 158, 11, 0.12);
      --warning-border: rgba(251, 191, 36, 0.28);
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.25);
      --shadow-md: 0 18px 50px rgba(0, 0, 0, 0.35);
      --topbar-bg: rgba(11, 15, 25, 0.82);
      --token-org-bg: rgba(59, 130, 246, 0.14);
      --token-org-fg: #93C5FD;
      --token-org-border: rgba(96, 165, 250, 0.28);
      --token-person-bg: rgba(139, 92, 246, 0.14);
      --token-person-fg: #C4B5FD;
      --token-person-border: rgba(167, 139, 250, 0.28);
      --token-secret-bg: rgba(244, 63, 94, 0.14);
      --token-secret-fg: #FDA4AF;
      --token-secret-border: rgba(251, 113, 133, 0.28);
      --token-net-bg: rgba(6, 182, 212, 0.14);
      --token-net-fg: #67E8F9;
      --token-net-border: rgba(34, 211, 238, 0.28);
      --token-gov-bg: rgba(245, 158, 11, 0.14);
      --token-gov-fg: #FCD34D;
      --token-gov-border: rgba(251, 191, 36, 0.28);
      --token-account-bg: rgba(99, 102, 241, 0.14);
      --token-account-fg: #A5B4FC;
      --token-account-border: rgba(129, 140, 248, 0.28);
      --token-amount-bg: rgba(16, 185, 129, 0.14);
      --token-amount-fg: #6EE7B7;
      --token-amount-border: rgba(52, 211, 153, 0.28);
    }

    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    html { background: var(--bg); }
    body {
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.5;
      text-rendering: optimizeLegibility;
      -webkit-font-smoothing: antialiased;
    }
    body.modal-open { overflow: hidden; }
    button, input, textarea { font: inherit; }
    button { color: inherit; }
    button:disabled { cursor: not-allowed; opacity: 0.55; }
    h2, h3, p { margin: 0; }
    svg { display: block; }
    ::selection { background: var(--accent-soft); }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .hidden { display: none !important; }

    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--topbar-bg);
      border-bottom: 1px solid var(--border);
      backdrop-filter: blur(16px);
    }
    .topbar-inner {
      max-width: 1440px;
      margin: 0 auto;
      padding: 10px 24px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: 18px;
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-logo {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      color: #FFFFFF;
      background: linear-gradient(145deg, #3B82F6, #4F46E5);
      box-shadow: 0 6px 16px rgba(37, 99, 235, 0.24);
      flex-shrink: 0;
    }
    .brand-logo svg { width: 19px; height: 19px; }
    .brand-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
    .brand-name { font-size: 16px; font-weight: 750; letter-spacing: -0.02em; }
    .brand-sub { margin-top: 2px; font-size: 10.5px; color: var(--text-3); letter-spacing: 0.03em; white-space: nowrap; }
    .offline-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: 4px;
      padding: 4px 8px;
      border: 1px solid var(--success-border);
      border-radius: 999px;
      background: var(--success-soft);
      color: var(--success);
      font-size: 11px;
      font-weight: 650;
      white-space: nowrap;
    }
    .offline-badge .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .topbar-center { display: flex; justify-content: center; }
    .pack-switch {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: var(--surface-2);
    }
    .pack-btn {
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
      padding: 6px 12px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--text-2);
      font-size: 12.5px;
      font-weight: 650;
      white-space: nowrap;
      transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
    }
    .pack-btn small { font-size: 10px; color: var(--text-3); font-weight: 500; }
    .pack-btn:hover { color: var(--text); background: var(--surface); }
    .pack-btn.active {
      color: var(--text);
      background: var(--surface);
      border-color: var(--border);
      box-shadow: var(--shadow-sm);
      transform: translateY(-1px);
    }
    .pack-btn.active small { color: var(--accent); }
    .topbar-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
    .license-pill, .icon-button {
      height: 36px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface);
      color: var(--text-2);
      font-size: 12px;
      font-weight: 650;
      transition: border-color 0.18s ease, background 0.18s ease, color 0.18s ease, transform 0.18s ease;
    }
    .license-pill:hover, .icon-button:hover {
      color: var(--text);
      border-color: var(--border-strong);
      background: var(--surface-2);
    }
    .license-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 0 11px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .license-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-3); flex-shrink: 0; }
    .license-pill[data-tier="pro"] .license-dot { background: var(--accent); }
    .license-pill[data-tier="team"] .license-dot { background: var(--success); }
    .license-pill[data-tier="error"] .license-dot { background: var(--danger); }
    .license-pill svg { width: 13px; height: 13px; color: var(--text-3); }
    .icon-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 0 10px; }
    .icon-button svg { width: 16px; height: 16px; }
    .button-label { white-space: nowrap; }
    .theme-toggle { width: 36px; padding: 0; }
    .theme-icon-moon { display: none; }
    :root[data-theme="dark"] .theme-icon-sun { display: none; }
    :root[data-theme="dark"] .theme-icon-moon { display: block; }

    .app-main {
      max-width: 1440px;
      margin: 0 auto;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .workflow-grid {
      display: grid;
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: 20px;
      align-items: start;
    }
    .panel {
      min-width: 0;
      padding: 20px;
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      background: var(--surface);
      box-shadow: var(--shadow-sm);
    }
    .step-card { position: relative; }
    .step-three { width: 100%; }
    .panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
    .step-title-wrap { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .step-number {
      width: 34px;
      height: 34px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border: 1px solid var(--accent-border);
      border-radius: 10px;
      background: var(--accent-soft);
      color: var(--accent);
      font-family: var(--mono);
      font-size: 11.5px;
      font-weight: 700;
    }
    .step-title { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .step-kicker { color: var(--accent); font-size: 10px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; }
    .step-title h2 { font-size: 18px; font-weight: 750; letter-spacing: -0.02em; }
    .step-sub { padding-top: 9px; color: var(--text-3); font-size: 11px; text-align: right; white-space: nowrap; }
    .panel-subhead { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .panel-subhead h3 { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
    .hint { color: var(--text-3); font-size: 11px; }

    .dropzone {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 20px 16px;
      border: 1px dashed var(--border-strong);
      border-radius: 12px;
      background: var(--surface-2);
      text-align: left;
      cursor: pointer;
      transition: border-color 0.18s ease, background 0.18s ease, transform 0.18s ease;
    }
    .dropzone:hover, .dropzone.drag {
      border-color: var(--accent);
      background: var(--accent-soft);
      transform: translateY(-1px);
    }
    .dropzone.drag { box-shadow: 0 0 0 3px var(--accent-ring); }
    .drop-icon {
      width: 38px;
      height: 38px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface);
      color: var(--accent);
    }
    .drop-icon svg { width: 18px; height: 18px; }
    .dropzone-copy { min-width: 0; }
    .dropzone-copy strong { display: block; color: var(--text); font-size: 13px; font-weight: 650; }
    .dropzone-copy span { display: block; margin-top: 3px; color: var(--text-3); font-family: var(--mono); font-size: 10.5px; }
    .dropzone-or { display: flex; align-items: center; gap: 10px; margin: 12px 0; color: var(--text-3); font-size: 11px; }
    .dropzone-or::before, .dropzone-or::after { content: ""; flex: 1; height: 1px; background: var(--border); }

    textarea {
      width: 100%;
      min-height: 146px;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 11px;
      outline: none;
      resize: vertical;
      background: var(--surface-2);
      color: var(--text);
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.65;
      transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
    }
    textarea::placeholder { color: var(--text-3); opacity: 0.82; }
    textarea:focus, .field input:focus {
      border-color: var(--accent);
      background: var(--surface);
      box-shadow: 0 0 0 3px var(--accent-ring);
    }
    .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .label { color: var(--text-2); font-size: 11.5px; font-weight: 650; }
    .label small { margin-left: 4px; color: var(--text-3); font-size: 10.5px; font-weight: 500; }
    .field input {
      width: 100%;
      height: 38px;
      padding: 0 11px;
      border: 1px solid var(--border);
      border-radius: 9px;
      outline: none;
      background: var(--surface-2);
      color: var(--text);
      font-size: 12.5px;
      transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
    }
    .field input::placeholder { color: var(--text-3); opacity: 0.78; }
    .field input:disabled { background: var(--surface-2); color: var(--text-3); }
    .field.inactive { opacity: 0.56; }
    .advanced { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
    .advanced summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      list-style: none;
      color: var(--text-2);
      font-size: 12px;
      font-weight: 650;
      user-select: none;
    }
    .advanced summary::-webkit-details-marker { display: none; }
    .advanced summary::after { content: "＋"; color: var(--text-3); font-family: var(--mono); }
    .advanced[open] summary::after { content: "－"; }
    .summary-hint { color: var(--text-3); font-size: 11px; font-weight: 500; }
    .advanced-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 12px; }
    .step-footnote { margin-top: 14px; color: var(--text-3); font-size: 11px; }
    .pdf-note {
      margin-top: 10px;
      padding: 9px 11px;
      border: 1px solid var(--accent-border);
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--text-2);
      font-size: 11px;
      line-height: 1.55;
    }

    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; margin-top: 12px; }
    .primary, .secondary, .ghost {
      height: 36px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 0 13px;
      border: 1px solid transparent;
      border-radius: 9px;
      font-size: 12.5px;
      font-weight: 650;
      white-space: nowrap;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
    }
    .primary {
      background: var(--primary-bg);
      color: var(--primary-text);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.16);
    }
    .primary:hover:not(:disabled) { background: var(--primary-hover); transform: translateY(-1px); box-shadow: 0 5px 14px rgba(37, 99, 235, 0.22); }
    .primary:active:not(:disabled) { transform: translateY(0); }
    .secondary { background: var(--surface); border-color: var(--border); color: var(--text-2); }
    .secondary:hover:not(:disabled) { background: var(--surface-2); border-color: var(--border-strong); color: var(--text); }
    .ghost { background: transparent; color: var(--text-2); }
    .ghost:hover:not(:disabled) { background: var(--surface-2); color: var(--text); }
    .small { height: 30px; padding: 0 10px; font-size: 11.5px; }
    .file-chip {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      gap: 6px;
      padding: 5px 10px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--surface-2);
      color: var(--text-2);
      font-family: var(--mono);
      font-size: 10.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .file-chip::before { content: "◆"; color: var(--accent); font-size: 8px; flex-shrink: 0; }
    .file-button {
      height: 36px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 0 12px;
      border: 1px solid var(--border);
      border-radius: 9px;
      background: var(--surface);
      color: var(--text-2);
      font-size: 12.5px;
      font-weight: 650;
      cursor: pointer;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
    }
    .file-button:hover { background: var(--surface-2); border-color: var(--border-strong); color: var(--text); }

    .alert {
      margin-top: 10px;
      padding: 10px 12px;
      border: 1px solid var(--danger-border);
      border-radius: 10px;
      background: var(--danger-soft);
      color: var(--danger);
      font-size: 12px;
      line-height: 1.55;
    }
    .empty-state {
      padding: 27px 18px;
      border: 1px dashed var(--border);
      border-radius: 12px;
      background: var(--surface-2);
      color: var(--text-3);
      text-align: center;
      font-size: 12px;
      line-height: 1.75;
    }
    .empty-state strong { display: block; margin-bottom: 4px; color: var(--text-2); font-size: 13px; }
    .empty-state-icon { width: 38px; height: 38px; margin: 0 auto 10px; display: grid; place-items: center; border: 1px solid var(--border); border-radius: 11px; background: var(--surface); color: var(--accent); }
    .empty-state-icon svg { width: 18px; height: 18px; }

    .result { margin-top: 14px; }
    .leak-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 14px 16px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface-2);
    }
    .leak-banner.compact { padding: 12px 14px; }
    .leak-banner.is-passed { border-color: var(--success-border); background: var(--success-soft); }
    .leak-banner.is-blocked, .leak-banner.is-failed { border-color: var(--danger-border); background: var(--danger-soft); }
    .leak-banner-main { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; min-width: 0; }
    .leak-banner .meta { color: var(--text-2); font-size: 11.5px; word-break: break-word; }
    .chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
    .leak-banner > .chips { justify-content: flex-end; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 3px 8px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--surface);
      color: var(--text-2);
      font-size: 10.5px;
      white-space: nowrap;
    }
    .chip strong { color: var(--text); font-weight: 700; }
    .chip.muted-chip { color: var(--text-3); }
    .chip.ok { border-color: var(--success-border); background: var(--success-soft); color: var(--success); }
    .chip.bad, .chip.bad-chip { border-color: var(--danger-border); background: var(--danger-soft); color: var(--danger); }

    .status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border: 1px solid transparent;
      border-radius: 999px;
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .status::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .status.neutral { border-color: var(--border); background: var(--surface); color: var(--text-2); }
    .status.passed { border-color: var(--success-border); background: var(--success-soft); color: var(--success); }
    .status.blocked, .status.failed { border-color: var(--danger-border); background: var(--danger-soft); color: var(--danger); }
    .status.small { padding: 3px 8px; font-size: 9.5px; }
    .status.tier-community { border-color: var(--border); background: var(--surface); color: var(--text-2); }
    .status.tier-pro { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent); }
    .status.tier-team { border-color: var(--success-border); background: var(--success-soft); color: var(--success); }

    .violations, .checks {
      margin-top: 10px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-2);
      color: var(--text-2);
      font-size: 11.5px;
      line-height: 1.6;
    }
    .violations { border-color: var(--danger-border); background: var(--danger-soft); color: var(--danger); }
    .violations strong, .checks strong { display: block; font-size: 11.5px; }
    .violations ul { margin: 6px 0 0; padding-left: 16px; }
    .violations li { margin: 3px 0; word-break: break-word; }
    .checks.warn-check { border-color: var(--warning-border); background: var(--warning-soft); color: var(--warning); }
    .checks .chips { margin-top: 8px; }
    .preview-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 14px 0 8px; }
    .section-label { color: var(--text-2); font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
    .preview-actions { display: flex; align-items: center; gap: 7px; }
    .preview {
      margin: 0;
      max-height: 360px;
      overflow: auto;
      padding: 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface-2);
      color: var(--text);
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.7;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .preview.ask-preview { max-height: 300px; }
    .token {
      display: inline-block;
      margin: 0 1px;
      padding: 1px 5px;
      border: 1px solid transparent;
      border-radius: 5px;
      font-family: var(--mono);
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1.4;
      vertical-align: baseline;
    }
    .token-org { border-color: var(--token-org-border); background: var(--token-org-bg); color: var(--token-org-fg); }
    .token-person { border-color: var(--token-person-border); background: var(--token-person-bg); color: var(--token-person-fg); }
    .token-secret { border-color: var(--token-secret-border); background: var(--token-secret-bg); color: var(--token-secret-fg); }
    .token-net_addr { border-color: var(--token-net-border); background: var(--token-net-bg); color: var(--token-net-fg); }
    .token-gov_id { border-color: var(--token-gov-border); background: var(--token-gov-bg); color: var(--token-gov-fg); }
    .token-account { border-color: var(--token-account-border); background: var(--token-account-bg); color: var(--token-account-fg); }
    .token-amount { border-color: var(--token-amount-border); background: var(--token-amount-bg); color: var(--token-amount-fg); }

    .ask-config-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
    .ask-input-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .inline-hint { margin-left: 2px; }
    .tabs {
      display: inline-flex;
      max-width: 100%;
      gap: 3px;
      margin-bottom: 16px;
      padding: 3px;
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: var(--surface-2);
    }
    .tab {
      padding: 8px 12px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--text-2);
      font-size: 12px;
      font-weight: 650;
      white-space: nowrap;
      transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }
    .tab:hover { color: var(--text); background: var(--surface); }
    .tab.active { color: var(--text); background: var(--surface); border-color: var(--border); box-shadow: var(--shadow-sm); }
    .tab-panel { min-width: 0; }

    .page-footer { max-width: 1440px; margin: 0 auto; padding: 4px 24px 28px; color: var(--text-3); font-size: 11px; text-align: center; }

    .drawer-overlay {
      position: fixed;
      inset: 0;
      z-index: 40;
      background: rgba(15, 23, 42, 0.34);
      backdrop-filter: blur(2px);
    }
    :root[data-theme="dark"] .drawer-overlay { background: rgba(0, 0, 0, 0.58); }
    .drawer {
      position: fixed;
      top: 0;
      right: 0;
      z-index: 50;
      width: min(760px, 100vw);
      height: 100vh;
      padding: 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      overflow: hidden;
      border-left: 1px solid var(--border);
      background: var(--surface);
      box-shadow: -20px 0 70px rgba(15, 23, 42, 0.16);
      visibility: hidden;
      transform: translateX(103%);
      transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0.24s ease;
    }
    .drawer.open { visibility: visible; transform: translateX(0); }
    .drawer-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
    .drawer-header h2 { margin-top: 2px; font-size: 20px; font-weight: 750; letter-spacing: -0.02em; }
    .drawer-sub { margin-top: 4px; color: var(--text-3); font-size: 11.5px; line-height: 1.5; }
    .drawer-toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
    .drawer-export {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: var(--surface-2);
    }
    .checkbox-label { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 11.5px; cursor: pointer; }
    .checkbox-label input { width: 14px; height: 14px; accent-color: var(--accent); }
    .export-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .audit-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
    .audit-summary .meta { color: var(--text-3); font-size: 11.5px; }
    .table-wrap { flex: 1; overflow: auto; border: 1px solid var(--border); border-radius: 11px; background: var(--surface); }
    .audit-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    .audit-table th {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 10px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text-3);
      font-weight: 600;
      text-align: left;
      white-space: nowrap;
    }
    .audit-table td { padding: 10px; border-bottom: 1px solid var(--border); color: var(--text-2); vertical-align: top; }
    .audit-table tbody tr:last-child td { border-bottom: 0; }
    .audit-table tbody tr:hover td { background: var(--surface-2); }
    .audit-table .empty { padding: 24px; color: var(--text-3); text-align: center; }
    .case-cell { font-family: var(--mono); font-size: 10.5px; color: var(--text-2); word-break: break-all; }
    .hash { font-family: var(--mono); font-size: 10.5px; color: var(--text-3); }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 60;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: rgba(15, 23, 42, 0.42);
      backdrop-filter: blur(3px);
    }
    :root[data-theme="dark"] .modal-backdrop { background: rgba(0, 0, 0, 0.62); }
    .modal {
      width: min(560px, 100%);
      max-height: min(88vh, 920px);
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 22px;
      overflow: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      background: var(--surface);
      box-shadow: 0 28px 90px rgba(15, 23, 42, 0.26);
    }
    .modal.modal-wide { width: min(860px, 100%); }
    .modal-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
    .modal-header h2 { margin-top: 2px; font-size: 18px; font-weight: 750; letter-spacing: -0.02em; }
    .modal-sub { margin-top: 4px; color: var(--text-3); font-size: 11px; }
    .modal-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
    .license-current { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-2); }
    .license-current-top { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
    .license-current-top .meta { color: var(--text-2); font-size: 11.5px; }
    .license-details { display: grid; gap: 6px; color: var(--text-2); font-size: 12px; }
    .license-detail { display: flex; gap: 9px; }
    .license-detail-label { width: 82px; flex-shrink: 0; color: var(--text-3); }
    .license-detail-value { min-width: 0; word-break: break-word; line-height: 1.55; }
    .license-form { display: flex; flex-direction: column; gap: 8px; }
    .license-form textarea { min-height: 88px; }
    .license-note { color: var(--text-3); font-size: 11px; line-height: 1.65; }
    .data-dir-strip {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-2);
      color: var(--text-2);
      font-size: 11px;
      line-height: 1.5;
    }
    .data-dir-label { flex-shrink: 0; color: var(--text-3); }
    .data-dir-path {
      flex: 1 1 220px;
      min-width: 0;
      overflow-wrap: anywhere;
      color: var(--text-2);
      font-family: var(--mono);
      font-size: 10.5px;
    }
    .data-dir-strip .ghost { flex-shrink: 0; }
    .report-preview {
      flex: 1;
      max-height: 62vh;
      margin: 0;
      overflow: auto;
      padding: 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface-2);
      color: var(--text-2);
      font-family: var(--mono);
      font-size: 11.5px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .toast-stack {
      position: fixed;
      top: 72px;
      right: 24px;
      z-index: 80;
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: min(360px, calc(100vw - 32px));
      pointer-events: none;
    }
    .toast {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: var(--surface);
      box-shadow: var(--shadow-md);
      color: var(--text-2);
      font-size: 12px;
      line-height: 1.5;
      animation: toast-in 0.2s ease-out;
      pointer-events: auto;
    }
    .toast.success { border-color: var(--success-border); }
    .toast.error { border-color: var(--danger-border); }
    .toast.info { border-color: var(--accent-border); }
    .toast.leaving { opacity: 0; transform: translateY(-4px); transition: opacity 0.2s ease, transform 0.2s ease; }
    .toast-dot { width: 7px; height: 7px; margin-top: 5px; flex-shrink: 0; border-radius: 50%; background: var(--accent); }
    .toast.success .toast-dot { background: var(--success); }
    .toast.error .toast-dot { background: var(--danger); }
    .toast-text { min-width: 0; word-break: break-word; }
    @keyframes toast-in { from { opacity: 0; transform: translateY(-6px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }

    * { scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent; }
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 999px; }
    ::-webkit-scrollbar-track { background: transparent; }

    @media (max-width: 1180px) {
      .workflow-grid { grid-template-columns: 1fr; }
      .brand-sub { display: none; }
    }
    @media (max-width: 1040px) {
      .topbar-inner { grid-template-columns: minmax(0, 1fr) auto; row-gap: 10px; }
      .topbar-center { grid-column: 1 / -1; grid-row: 2; justify-content: flex-start; overflow-x: auto; }
      .topbar-actions { gap: 6px; }
      .app-main { padding: 18px; }
    }
    @media (max-width: 760px) {
      .topbar-inner { padding: 10px 14px; }
      .offline-badge { padding: 3px 7px; font-size: 10px; }
      .button-label { display: none; }
      .icon-button { width: 36px; padding: 0; }
      .app-main { padding: 14px; gap: 14px; }
      .panel { padding: 16px; }
      .panel-heading { gap: 10px; }
      .step-sub { display: none; }
      .ask-config-grid { grid-template-columns: 1fr; }
      .step-title h2 { font-size: 16px; }
      .preview-toolbar { align-items: flex-start; flex-direction: column; }
      .leak-banner { align-items: flex-start; flex-direction: column; }
      .leak-banner > .chips { justify-content: flex-start; }
      .drawer { padding: 16px; }
      .modal-backdrop { padding: 14px; }
      .modal { padding: 18px; }
      .page-footer { padding: 4px 14px 24px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3 19 5.8v5.5c0 4.1-2.7 7.2-7 9.1-4.3-1.9-7-5-7-9.1V5.8L12 3Z"></path>
            <path d="m9.2 12 1.9 1.9 3.8-3.9"></path>
          </svg>
        </div>
        <div class="brand-text">
          <span class="brand-name">LocalVeil</span>
          <span class="brand-sub">LOCAL-FIRST PRIVACY WORKSPACE</span>
        </div>
        <span class="offline-badge"><span class="dot"></span>100% 离线零外联</span>
      </div>
      <div class="topbar-center">
        <div class="pack-switch" id="packSwitch" role="group" aria-label="选择行业规则包">
          <button type="button" class="pack-btn active" data-pack="dev" aria-pressed="true">研发<small>DevOps</small></button>
          <button type="button" class="pack-btn" data-pack="legal" aria-pressed="false">律所<small>Legal</small></button>
          <button type="button" class="pack-btn" data-pack="finance" aria-pressed="false">财务<small>Finance</small></button>
        </div>
      </div>
      <div class="topbar-actions">
        <button type="button" class="license-pill" id="licenseStatusBtn" data-tier="community" aria-haspopup="dialog" title="授权管理">
          <span class="license-dot"></span>
          <span id="licensePillText">Community</span>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m6 8 4 4 4-4"></path>
          </svg>
        </button>
        <button type="button" class="icon-button" id="auditToggle" aria-expanded="false" title="审计面板" aria-label="打开审计面板">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M8 6h9"></path>
            <path d="M8 12h9"></path>
            <path d="M8 18h6"></path>
            <path d="M4 6h.01"></path>
            <path d="M4 12h.01"></path>
            <path d="M4 18h.01"></path>
          </svg>
          <span class="button-label">审计</span>
        </button>
        <button type="button" class="icon-button theme-toggle" id="themeToggle" title="切换深浅主题" aria-label="切换深色主题" aria-pressed="false">
          <svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4"></circle>
            <path d="M12 2v2"></path>
            <path d="M12 20v2"></path>
            <path d="m4.93 4.93 1.42 1.42"></path>
            <path d="m17.65 17.65 1.42 1.42"></path>
            <path d="M2 12h2"></path>
            <path d="M20 12h2"></path>
            <path d="m19.07 4.93-1.42 1.42"></path>
            <path d="m6.35 17.65-1.42 1.42"></path>
          </svg>
          <svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z"></path>
          </svg>
        </button>
      </div>
    </div>
  </header>

  <main class="app-main">
    <div class="workflow-grid">
      <article class="panel step-card" aria-labelledby="redactTitle">
        <div class="panel-heading">
          <div class="step-title-wrap">
            <span class="step-number">01</span>
            <div class="step-title">
              <span class="step-kicker">STEP 1 · 脱敏区</span>
              <h2 id="redactTitle">导入与脱敏配置</h2>
            </div>
          </div>
          <span class="step-sub">本地规则 · 零外联</span>
        </div>

        <div class="dropzone" id="redactDrop" role="button" tabindex="0" aria-label="上传或拖拽待脱敏文件">
          <div class="drop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 16V4"></path>
              <path d="m7 9 5-5 5 5"></path>
              <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path>
            </svg>
          </div>
          <div class="dropzone-copy">
            <strong>拖拽文件到此处，或点击选择</strong>
            <span>.log / .txt / .sql / .md / .docx / .xlsx / .pdf</span>
          </div>
          <input type="file" id="redactFile" accept=".log,.txt,.sql,.md,.docx,.xlsx,.pdf" hidden>
        </div>
        <div class="pdf-note">PDF 支持提取文本脱敏与 AI 审阅，还原后导出文本/Markdown 报告</div>
        <div class="dropzone-or"><span>或直接粘贴文本 / 日志</span></div>
        <textarea id="redactText" spellcheck="false" aria-label="待脱敏文本" placeholder="粘贴日志、SQL、合同片段或其他待发送给 AI 的文本…"></textarea>
        <div class="actions">
          <button type="button" class="primary" id="redactBtn">执行脱敏</button>
          <span class="file-chip hidden" id="redactFileChip"></span>
        </div>
        <div class="alert hidden" id="redactError" role="alert"></div>

        <details class="advanced">
          <summary>
            <span>高级选项</span>
            <span class="summary-hint">Case ID · 行业规则参数</span>
          </summary>
          <div class="advanced-grid">
            <label class="field" for="caseInput">
              <span class="label">Case ID <small>同一案例共享本地 Vault</small></span>
              <input id="caseInput" autocomplete="off" spellcheck="false" placeholder="case-xxxxxxxx">
            </label>
            <label class="field" for="partyInput">
              <span class="label" id="partyLabelText">内部服务名 / 私有域名</span>
              <input id="partyInput" autocomplete="off" spellcheck="false" placeholder="内部服务名或私有域名">
            </label>
            <label class="field" id="amountField" for="amountInput">
              <span class="label">财务金额列名 <small>仅财务 XLSX</small></span>
              <input id="amountInput" autocomplete="off" spellcheck="false" placeholder="金额,收入,成本">
            </label>
          </div>
        </details>
        <div class="step-footnote">本地规则与门禁先于任何外发调用；原始文件与文本不会离开本机。</div>
      </article>

      <article class="panel step-card" aria-labelledby="step2Title">
        <div class="panel-heading">
          <div class="step-title-wrap">
            <span class="step-number">02</span>
            <div class="step-title">
              <span class="step-kicker">STEP 2 · 零泄露门禁</span>
              <h2 id="step2Title">脱敏预览</h2>
            </div>
          </div>
          <span class="step-sub">门禁优先 · 仅放行安全内容</span>
        </div>

        <div class="empty-state" id="redactEmpty">
          <div class="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3 19 5.8v5.5c0 4.1-2.7 7.2-7 9.1-4.3-1.9-7-5-7-9.1V5.8L12 3Z"></path>
              <path d="m9.2 12 1.9 1.9 3.8-3.9"></path>
            </svg>
          </div>
          <strong>等待一次安全的脱敏</strong>
          执行脱敏后，这里会显示门禁结论、实体分类与高亮占位符预览。
        </div>

        <div class="result hidden" id="redactResult">
          <div class="leak-banner" id="redactBanner">
            <div class="leak-banner-main">
              <span class="status neutral" id="redactStatus" role="status" aria-live="polite">PENDING</span>
              <span class="meta" id="redactMeta"></span>
            </div>
            <div class="chips" id="redactCounts"></div>
          </div>
          <div class="violations hidden" id="redactViolations"></div>
          <div class="preview-toolbar">
            <span class="section-label">脱敏预览</span>
            <div class="preview-actions">
              <button type="button" class="ghost small" id="copyRedactBtn" disabled>复制文本</button>
              <button type="button" class="secondary small" id="redactDownload" disabled>下载脱敏文件</button>
            </div>
          </div>
          <pre class="preview" id="redactPreview"></pre>
          <div class="step-footnote">文件只在本机生成，不发起外部请求。</div>
        </div>
      </article>
    </div>

    <section class="panel step-card step-three" aria-labelledby="step3Title">
      <div class="panel-heading">
        <div class="step-title-wrap">
          <span class="step-number">03</span>
          <div class="step-title">
            <span class="step-kicker">STEP 3 · 生成最终成品</span>
            <h2 id="step3Title">AI 问询与无损还原</h2>
          </div>
        </div>
        <span class="step-sub">A. 一键直连模型 / B. 手动还原</span>
      </div>

      <div class="tabs" role="tablist" aria-label="第三步操作">
        <button type="button" class="tab active" id="tabAsk" role="tab" aria-selected="true" aria-controls="askPanel">A. 一键直连本地/授权 AI</button>
        <button type="button" class="tab" id="tabRestore" role="tab" aria-selected="false" aria-controls="restorePanel">B. 手动粘贴或上传 AI 结果还原</button>
      </div>

      <div class="tab-panel" id="askPanel" role="tabpanel" aria-labelledby="tabAsk">
        <div class="panel-subhead">
          <h3 id="askTitle">AI 问询</h3>
          <span class="hint">gate → model → rehydrate</span>
        </div>
        <div class="ask-config-grid">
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
        <div class="ask-input-row">
          <label class="file-button" for="askFile" role="button" tabindex="0">选择文件
            <input type="file" id="askFile" accept=".log,.txt,.sql,.md,.docx,.xlsx,.pdf" hidden>
          </label>
          <span class="file-chip hidden" id="askFileChip"></span>
        </div>
        <textarea id="askText" spellcheck="false" aria-label="待 AI 问询文本" placeholder="上传文件或粘贴文本；先由本地门禁确认无敏感原文泄漏，再调用模型…"></textarea>
        <div class="actions">
          <button type="button" class="primary" id="askBtn">先门禁，再问 AI</button>
          <span class="hint inline-hint">提示词与文件会一起过门禁</span>
        </div>
        <div class="alert hidden" id="askError" role="alert"></div>

        <div class="empty-state" id="askEmpty">
          <div class="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 6h14v10H9l-4 3V6Z"></path>
              <path d="M9 10h6"></path>
              <path d="M9 13h4"></path>
            </svg>
          </div>
          <strong>直连本地或授权模型</strong>
          文件与提示词先经过本地门禁，模型只接收脱敏后的内容。
        </div>

        <div class="result hidden" id="askResult">
          <div class="leak-banner compact" id="askBanner">
            <div class="leak-banner-main">
              <span class="status neutral" id="askStatus" role="status" aria-live="polite">PENDING</span>
              <span class="meta" id="askMeta"></span>
            </div>
          </div>
          <div class="violations hidden" id="askViolations"></div>
          <div class="preview-toolbar">
            <span class="section-label">AI 回答</span>
            <div class="preview-actions">
              <button type="button" class="ghost small" id="copyAskBtn" disabled>复制回答</button>
              <button type="button" class="secondary small" id="askDownload" disabled>下载回答</button>
            </div>
          </div>
          <pre class="preview ask-preview" id="askPreview"></pre>
        </div>
      </div>

      <div class="tab-panel hidden" id="restorePanel" role="tabpanel" aria-labelledby="tabRestore">
        <div class="panel-subhead">
          <h3 id="restoreTitle">还原区</h3>
          <span class="hint">vault → rehydrate</span>
        </div>
        <div class="dropzone" id="restoreDrop" role="button" tabindex="0" aria-label="上传 AI 修改后的文件">
          <div class="drop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 4v12"></path>
              <path d="m7 11 5 5 5-5"></path>
              <path d="M4 20h16"></path>
            </svg>
          </div>
          <div class="dropzone-copy">
            <strong>上传 AI 修改或审核后的脱敏文件</strong>
            <span>支持 .docx / .xlsx / .pdf / .txt，或粘贴含占位符的 AI 回复</span>
          </div>
          <input type="file" id="restoreFile" accept=".log,.txt,.sql,.md,.docx,.xlsx,.pdf" hidden>
        </div>
        <div class="dropzone-or"><span>或粘贴 AI 回复文本</span></div>
        <textarea id="restoreText" spellcheck="false" aria-label="AI 回复文本" placeholder="粘贴含 [ORG_A] 等占位符的 AI 回复；将使用同一 Case ID 的本地加密 Vault 还原…"></textarea>
        <div class="actions">
          <button type="button" class="primary" id="restoreBtn">一键还原</button>
          <span class="file-chip hidden" id="restoreFileChip"></span>
        </div>
        <div class="alert hidden" id="restoreError" role="alert"></div>

        <div class="empty-state" id="restoreEmpty">
          <div class="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 12a8 8 0 1 0 2.3-5.7"></path>
              <path d="M4 4v5h5"></path>
            </svg>
          </div>
          <strong>无损还原 AI 结果</strong>
          把 AI 回复或修改后的文件带回来，使用同一 Case ID 的本地 Vault 替换占位符。
        </div>

        <div class="result hidden" id="restoreResult">
          <div class="leak-banner compact" id="restoreBanner">
            <div class="leak-banner-main">
              <span class="status neutral" id="restoreStatus" role="status" aria-live="polite">PENDING</span>
              <span class="meta" id="restoreMeta"></span>
            </div>
          </div>
          <div id="restoreDetails"></div>
          <div class="preview-toolbar">
            <span class="section-label">还原预览</span>
            <div class="preview-actions">
              <button type="button" class="ghost small" id="copyRestoreBtn" disabled>复制文本</button>
              <button type="button" class="secondary small" id="restoreDownload" disabled>下载还原文件</button>
            </div>
          </div>
          <pre class="preview" id="restorePreview"></pre>
          <div class="step-footnote">还原使用本地加密 Vault；财务 XLSX 同时校验守恒。</div>
        </div>
      </div>
    </section>
  </main>

  <footer class="page-footer">LocalVeil · 数据仅在本机加密保存 · 页面不加载任何外部脚本、样式或字体</footer>

  <div class="drawer-overlay hidden" id="auditOverlay"></div>
  <aside class="drawer" id="auditDrawer" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="auditTitle">
    <div class="drawer-header">
      <div>
        <span class="step-kicker">COMPLIANCE</span>
        <h2 id="auditTitle">审计面板</h2>
        <p class="drawer-sub">哈希链记录只包含哈希、实体计数与门禁结果，不包含原文。</p>
      </div>
      <button type="button" class="icon-button" id="auditClose" aria-label="关闭审计面板">×</button>
    </div>
    <div class="drawer-toolbar">
      <button type="button" class="secondary" id="auditRefresh">刷新</button>
      <button type="button" class="primary" id="auditVerify">校验哈希链完整性</button>
    </div>
    <div class="drawer-export">
      <label class="checkbox-label" for="auditAllCases">
        <input type="checkbox" id="auditAllCases">
        导出全部案件
      </label>
      <div class="export-actions">
        <button type="button" class="secondary small" id="auditExportMarkdown">导出 Markdown 报告</button>
        <button type="button" class="secondary small" id="auditExportJson">导出 JSON 报告</button>
      </div>
    </div>
    <div class="audit-summary">
      <span class="status neutral" id="chainStatus" role="status" aria-live="polite">未校验</span>
      <span class="meta" id="auditMeta">正在读取本地审计日志…</span>
    </div>
    <div class="table-wrap">
      <table class="audit-table">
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
    <div class="data-dir-strip">
      <span class="data-dir-label">本地加密数据目录：</span>
      <code class="data-dir-path" id="auditDataDir">读取中…</code>
      <button type="button" class="ghost small" id="auditCopyDataDir" disabled>复制路径</button>
    </div>
  </aside>

  <div class="modal-backdrop hidden" id="licenseModal" role="dialog" aria-modal="true" aria-labelledby="licenseTitle">
    <div class="modal">
      <div class="modal-header">
        <div>
          <span class="step-kicker">LICENSE</span>
          <h2 id="licenseTitle">授权管理</h2>
          <p class="modal-sub">离线 Ed25519 验签 · 本机保存</p>
        </div>
        <button type="button" class="icon-button" id="licenseClose" aria-label="关闭授权管理">×</button>
      </div>
      <div class="license-current">
        <div class="license-current-top">
          <span class="status tier-community" id="licenseTierBadge">Community</span>
          <span class="meta" id="licenseMeta">检测当前授权中…</span>
        </div>
        <div class="license-details" id="licenseDetails"></div>
      </div>
      <div class="license-form">
        <label class="label" for="licenseKeyInput">粘贴 LV1... 授权 Key</label>
        <textarea id="licenseKeyInput" rows="3" spellcheck="false" placeholder="LV1.eyJ..."></textarea>
        <div class="actions">
          <button type="button" class="primary" id="licenseActivateBtn">验证并激活</button>
          <span class="hint">激活后写入本机数据目录，立即生效</span>
        </div>
        <div class="alert hidden" id="licenseError" role="alert"></div>
      </div>
      <p class="license-note">Community：文本/日志/PDF 文本脱敏、门禁校验与单次内存会话；Pro：持久化加密 Vault、.docx/.xlsx 原格式回填与财务保真缩放；Team：强制策略锁定与合规报告导出。</p>
      <div class="data-dir-strip">
        <span class="data-dir-label">本地加密数据目录：</span>
        <code class="data-dir-path" id="licenseDataDir">读取中…</code>
        <button type="button" class="ghost small" id="licenseCopyDataDir" disabled>复制路径</button>
      </div>
    </div>
  </div>

  <div class="modal-backdrop hidden" id="reportModal" role="dialog" aria-modal="true" aria-labelledby="reportTitle">
    <div class="modal modal-wide">
      <div class="modal-header">
        <div>
          <span class="step-kicker">EXPORT</span>
          <h2 id="reportTitle">合规报告预览</h2>
          <p class="modal-sub" id="reportMeta"></p>
        </div>
        <button type="button" class="icon-button" id="reportClose" aria-label="关闭报告预览">×</button>
      </div>
      <pre class="report-preview" id="reportPreview"></pre>
      <div class="modal-actions">
        <button type="button" class="primary" id="reportDownload">下载报告</button>
        <button type="button" class="secondary" id="reportCloseSecondary">关闭</button>
      </div>
    </div>
  </div>

  <div class="toast-stack" id="toastStack" aria-live="polite" aria-atomic="false"></div>

  <script>
    (function () {
      'use strict';

      var SETTINGS_KEY = 'localveil-workbench-settings';
      var THEME_KEY = 'localveil-theme';
      var TAB_KEY = 'localveil-step3-tab';

      var state = {
        pack: 'dev',
        redactFile: null,
        restoreFile: null,
        askFile: null,
        redactDownload: null,
        restoreDownload: null,
        askDownload: null,
        redactSafeText: '',
        restorePreviewText: '',
        askAnswer: null,
        report: null,
        license: null,
        dataDir: ''
      };

      function $(id) { return document.getElementById(id); }
      function packButtons() { return Array.prototype.slice.call(document.querySelectorAll('.pack-btn')); }

      var caseInput = $('caseInput');
      var partyInput = $('partyInput');
      var amountInput = $('amountInput');
      var amountField = $('amountField');
      var partyLabelText = $('partyLabelText');
      var redactText = $('redactText');
      var restoreText = $('restoreText');
      var askText = $('askText');
      var redactFileInput = $('redactFile');
      var restoreFileInput = $('restoreFile');
      var askFileInput = $('askFile');
      var redactFileChip = $('redactFileChip');
      var restoreFileChip = $('restoreFileChip');
      var askFileChip = $('askFileChip');
      var redactBtn = $('redactBtn');
      var restoreBtn = $('restoreBtn');
      var askBtn = $('askBtn');
      var redactDownload = $('redactDownload');
      var restoreDownload = $('restoreDownload');
      var askDownload = $('askDownload');
      var redactError = $('redactError');
      var restoreError = $('restoreError');
      var askError = $('askError');
      var redactResult = $('redactResult');
      var restoreResult = $('restoreResult');
      var askResult = $('askResult');
      var redactEmpty = $('redactEmpty');
      var restoreEmpty = $('restoreEmpty');
      var askEmpty = $('askEmpty');
      var redactStatus = $('redactStatus');
      var restoreStatus = $('restoreStatus');
      var askStatus = $('askStatus');
      var redactMeta = $('redactMeta');
      var restoreMeta = $('restoreMeta');
      var askMeta = $('askMeta');
      var redactCounts = $('redactCounts');
      var redactViolations = $('redactViolations');
      var redactPreview = $('redactPreview');
      var restoreDetails = $('restoreDetails');
      var restorePreview = $('restorePreview');
      var askViolations = $('askViolations');
      var askPreview = $('askPreview');
      var redactBanner = $('redactBanner');
      var restoreBanner = $('restoreBanner');
      var askBanner = $('askBanner');
      var copyRedactBtn = $('copyRedactBtn');
      var copyRestoreBtn = $('copyRestoreBtn');
      var copyAskBtn = $('copyAskBtn');
      var chainStatus = $('chainStatus');
      var auditMeta = $('auditMeta');
      var auditRows = $('auditRows');
      var auditError = $('auditError');
      var auditRefresh = $('auditRefresh');
      var auditVerify = $('auditVerify');
      var auditDataDir = $('auditDataDir');
      var auditCopyDataDir = $('auditCopyDataDir');
      var auditDrawer = $('auditDrawer');
      var auditOverlay = $('auditOverlay');
      var auditToggle = $('auditToggle');
      var auditClose = $('auditClose');
      var auditAllCases = $('auditAllCases');
      var auditExportMarkdown = $('auditExportMarkdown');
      var auditExportJson = $('auditExportJson');
      var themeToggle = $('themeToggle');
      var licenseStatusBtn = $('licenseStatusBtn');
      var licensePillText = $('licensePillText');
      var licenseModal = $('licenseModal');
      var licenseClose = $('licenseClose');
      var licenseTierBadge = $('licenseTierBadge');
      var licenseMeta = $('licenseMeta');
      var licenseDetails = $('licenseDetails');
      var licenseKeyInput = $('licenseKeyInput');
      var licenseActivateBtn = $('licenseActivateBtn');
      var licenseError = $('licenseError');
      var licenseDataDir = $('licenseDataDir');
      var licenseCopyDataDir = $('licenseCopyDataDir');
      var reportModal = $('reportModal');
      var reportTitle = $('reportTitle');
      var reportMeta = $('reportMeta');
      var reportPreview = $('reportPreview');
      var reportDownload = $('reportDownload');
      var reportClose = $('reportClose');
      var reportCloseSecondary = $('reportCloseSecondary');
      var toastStack = $('toastStack');
      var tabAsk = $('tabAsk');
      var tabRestore = $('tabRestore');
      var askPanel = $('askPanel');
      var restorePanel = $('restorePanel');
      var askPrompt = $('askPrompt');
      var askEndpoint = $('askEndpoint');
      var askModel = $('askModel');
      var askApiKey = $('askApiKey');

      function showToast(message, kind) {
        if (!toastStack) {
          return;
        }
        var toast = document.createElement('div');
        toast.className = 'toast ' + (kind || 'info');
        var dot = document.createElement('span');
        dot.className = 'toast-dot';
        var text = document.createElement('span');
        text.className = 'toast-text';
        text.textContent = String(message);
        toast.appendChild(dot);
        toast.appendChild(text);
        toastStack.appendChild(toast);
        setTimeout(function () {
          toast.classList.add('leaving');
          setTimeout(function () {
            if (toast.parentNode) {
              toast.parentNode.removeChild(toast);
            }
          }, 220);
        }, 3600);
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

      function notifyError(element, message) {
        showError(element, message);
        showToast(message, 'error');
      }

      function syncBodyLock() {
        var anyOpen = !licenseModal.classList.contains('hidden') ||
          !reportModal.classList.contains('hidden') ||
          auditDrawer.classList.contains('open');
        document.body.classList.toggle('modal-open', anyOpen);
      }

      function formatBytes(bytes) {
        var value = Number(bytes) || 0;
        if (value < 1024) {
          return value + ' B';
        }
        if (value < 1048576) {
          return (value / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
        }
        return (value / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB';
      }

      function formatDate(value) {
        if (!value) {
          return '—';
        }
        var date = new Date(value);
        if (isNaN(date.getTime())) {
          return String(value);
        }
        return date.toLocaleString();
      }

      function tierLabel(tier) {
        if (tier === 'pro') {
          return 'Pro';
        }
        if (tier === 'team') {
          return 'Team';
        }
        return 'Community';
      }

      function applyTheme(theme, persist) {
        if (theme !== 'dark' && theme !== 'light') {
          theme = 'light';
        }
        document.documentElement.setAttribute('data-theme', theme);
        themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
        themeToggle.setAttribute('aria-label', theme === 'dark' ? '切换到浅色主题' : '切换到深色主题');
        if (persist) {
          try {
            localStorage.setItem(THEME_KEY, theme);
          } catch (error) {
            // Storage can be unavailable in hardened browser profiles.
          }
        }
      }

      function loadTheme() {
        var theme = 'light';
        try {
          var saved = localStorage.getItem(THEME_KEY);
          if (saved === 'dark' || saved === 'light') {
            theme = saved;
          }
        } catch (error) {
          theme = 'light';
        }
        applyTheme(theme, false);
      }

      function toggleTheme() {
        var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next, true);
        showToast(next === 'dark' ? '已切换到深色模式' : '已切换到浅色模式', 'info');
      }

      function saveSettings() {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify({
            pack: state.pack,
            caseId: caseInput.value,
            party: partyInput.value,
            amount: amountInput.value,
            askPrompt: askPrompt.value,
            askEndpoint: askEndpoint.value,
            askModel: askModel.value
          }));
        } catch (error) {
          // Storage can be unavailable in hardened browser profiles.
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
          if (typeof saved.askPrompt === 'string') {
            askPrompt.value = saved.askPrompt;
          }
          if (typeof saved.askEndpoint === 'string') {
            askEndpoint.value = saved.askEndpoint;
          }
          if (typeof saved.askModel === 'string') {
            askModel.value = saved.askModel;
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
          partyLabelText.textContent = '内部服务名 / 私有域名';
          partyInput.placeholder = 'billing-api,*.corp.internal';
          redactText.placeholder = '粘贴生产日志、SQL、异常堆栈或其他待脱敏的研发文本…';
          askText.placeholder = '上传文件或粘贴日志片段，询问故障原因与风险…';
        } else if (pack === 'legal') {
          partyLabelText.textContent = '当事人名单';
          partyInput.placeholder = '北京星河科技有限公司,张伟';
          redactText.placeholder = '粘贴合同条款、主体信息或其他待脱敏的法律文本…';
          askText.placeholder = '上传合同或粘贴条款，询问风险与修改建议…';
        } else {
          partyLabelText.textContent = '供应商名单';
          partyInput.placeholder = '北京星河科技有限公司';
          redactText.placeholder = '粘贴财务数据、供应商与金额信息，或直接上传 .xlsx…';
          askText.placeholder = '上传报表或粘贴财务数据，询问异常与合规风险…';
        }
        if (persist) {
          saveSettings();
        }
      }

      function activateTab(tab, persist) {
        if (tab !== 'ask' && tab !== 'restore') {
          tab = 'ask';
        }
        var askActive = tab === 'ask';
        tabAsk.classList.toggle('active', askActive);
        tabAsk.setAttribute('aria-selected', askActive ? 'true' : 'false');
        tabRestore.classList.toggle('active', !askActive);
        tabRestore.setAttribute('aria-selected', askActive ? 'false' : 'true');
        askPanel.classList.toggle('hidden', !askActive);
        restorePanel.classList.toggle('hidden', askActive);
        if (persist) {
          try {
            localStorage.setItem(TAB_KEY, tab);
          } catch (error) {
            // Storage can be unavailable in hardened browser profiles.
          }
        }
      }

      function loadActiveTab() {
        var tab = 'ask';
        try {
          var saved = localStorage.getItem(TAB_KEY);
          if (saved === 'ask' || saved === 'restore') {
            tab = saved;
          }
        } catch (error) {
          tab = 'ask';
        }
        activateTab(tab, false);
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

      function getText(path) {
        return fetch(path, { cache: 'no-store' }).then(function (response) {
          return response.text().then(function (text) {
            if (!response.ok) {
              var message = '请求失败（HTTP ' + response.status + '）';
              try {
                var data = JSON.parse(text);
                if (data && data.error) {
                  message = data.error;
                }
              } catch (error) {
                if (text) {
                  message = text;
                }
              }
              throw new Error(message);
            }
            return text;
          });
        });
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

      function downloadTextFile(fileName, content, mimeType) {
        var blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }

      function copyText(text, label) {
        if (!text) {
          showToast('没有可复制的内容', 'info');
          return;
        }
        var done = function () {
          showToast((label || '内容') + '已复制到剪贴板', 'success');
        };
        var fallback = function () {
          try {
            var area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(area);
            if (ok) {
              done();
            } else {
              showToast('复制失败，请手动选择文本', 'error');
            }
          } catch (error) {
            showToast('复制失败，请手动选择文本', 'error');
          }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, fallback);
        } else {
          fallback();
        }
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

      function placeholderCategory(token) {
        var inner = token.slice(1, -1);
        var categories = ['NET_ADDR', 'GOV_ID', 'ACCOUNT', 'PERSON', 'SECRET', 'ORG', 'AMOUNT'];
        for (var index = 0; index < categories.length; index += 1) {
          if (inner.indexOf(categories[index] + '_') === 0) {
            return categories[index].toLowerCase();
          }
        }
        return 'other';
      }

      function renderHighlightedText(container, text) {
        container.textContent = '';
        if (!text) {
          container.textContent = '（空文本）';
          return;
        }
        var pattern = /\[(?:ORG|PERSON|GOV_ID|ACCOUNT|SECRET|NET_ADDR|AMOUNT)_(?:[A-Z]+|\d+)\]/g;
        var lastIndex = 0;
        var match;
        while ((match = pattern.exec(text)) !== null) {
          if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
          }
          var token = document.createElement('span');
          token.className = 'token token-' + placeholderCategory(match[0]);
          token.textContent = match[0];
          container.appendChild(token);
          lastIndex = pattern.lastIndex;
        }
        if (lastIndex < text.length) {
          container.appendChild(document.createTextNode(text.slice(lastIndex)));
        }
      }

      function renderViolations(container, violations) {
        container.textContent = '';
        if (!violations || violations.length === 0) {
          container.classList.add('hidden');
          return;
        }
        var title = document.createElement('strong');
        title.textContent = '门禁拦截摘要（敏感内容已掩码）';
        container.appendChild(title);
        var list = document.createElement('ul');
        violations.forEach(function (violation) {
          var item = document.createElement('li');
          item.textContent = '[' + violation.code + '] ' + violation.message + ' · ' + violation.snippet;
          list.appendChild(item);
        });
        container.appendChild(list);
        container.classList.remove('hidden');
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
        redactFileChip.textContent = file.name + ' · ' + formatBytes(file.size);
        redactFileChip.classList.remove('hidden');
        clearError(redactError);
        resetRedactResult();
      }

      function selectRestoreFile(file) {
        state.restoreFile = file;
        restoreText.value = '';
        restoreFileChip.textContent = file.name + ' · ' + formatBytes(file.size);
        restoreFileChip.classList.remove('hidden');
        clearError(restoreError);
        resetRestoreResult();
      }

      function selectAskFile(file) {
        state.askFile = file;
        askText.value = '';
        askFileChip.textContent = file.name + ' · ' + formatBytes(file.size);
        askFileChip.classList.remove('hidden');
        clearError(askError);
        resetAskResult();
      }

      function resetRedactResult() {
        state.redactDownload = null;
        state.redactSafeText = '';
        redactDownload.disabled = true;
        copyRedactBtn.disabled = true;
        redactResult.classList.add('hidden');
        redactEmpty.classList.remove('hidden');
        redactPreview.textContent = '';
        redactViolations.textContent = '';
        redactViolations.classList.add('hidden');
        redactCounts.textContent = '';
        redactMeta.textContent = '';
        redactBanner.className = 'leak-banner';
        setStatus(redactStatus, 'PENDING', 'neutral');
      }

      function resetRestoreResult() {
        state.restoreDownload = null;
        state.restorePreviewText = '';
        restoreDownload.disabled = true;
        copyRestoreBtn.disabled = true;
        restoreResult.classList.add('hidden');
        restoreEmpty.classList.remove('hidden');
        restorePreview.textContent = '';
        restoreDetails.textContent = '';
        restoreMeta.textContent = '';
        restoreBanner.className = 'leak-banner compact';
        setStatus(restoreStatus, 'PENDING', 'neutral');
      }

      function resetAskResult() {
        state.askDownload = null;
        state.askAnswer = null;
        askDownload.disabled = true;
        copyAskBtn.disabled = true;
        askResult.classList.add('hidden');
        askEmpty.classList.remove('hidden');
        askPreview.textContent = '';
        askViolations.textContent = '';
        askViolations.classList.add('hidden');
        askMeta.textContent = '';
        askBanner.className = 'leak-banner compact';
        setStatus(askStatus, 'PENDING', 'neutral');
      }

      function renderRedaction(data) {
        var passed = Boolean(data && data.gatePassed);
        setStatus(redactStatus, passed ? 'PASS · 零泄露' : 'BLOCKED · 已拦截', passed ? 'passed' : 'blocked');
        redactBanner.className = 'leak-banner ' + (passed ? 'is-passed' : 'is-blocked');
        redactMeta.textContent = data.fileName + ' → ' + data.outputFileName + ' · ' + (data.redactionCount || 0) + ' 处脱敏';
        renderEntityChips(redactCounts, data.entityCounts || {});
        renderViolations(redactViolations, data.violations || []);
        state.redactSafeText = data.preview || '';
        renderHighlightedText(redactPreview, state.redactSafeText);
        copyRedactBtn.disabled = state.redactSafeText.length === 0;
        state.redactDownload = passed && data.outputBase64 ? {
          base64: data.outputBase64,
          fileName: data.outputFileName,
          mimeType: data.mimeType
        } : null;
        redactDownload.disabled = !state.redactDownload;
        redactEmpty.classList.add('hidden');
        redactResult.classList.remove('hidden');
        showToast(passed ? '脱敏完成，门禁已通过' : '门禁拦截，未生成输出文件', passed ? 'success' : 'error');
      }

      function renderRestoration(data) {
        var passed = Boolean(data && data.checksPassed);
        setStatus(restoreStatus, passed ? 'RESTORED' : 'FAILED', passed ? 'passed' : 'failed');
        restoreBanner.className = 'leak-banner compact ' + (passed ? 'is-passed' : 'is-failed');
        restoreMeta.textContent = data.fileName + ' → ' + data.outputFileName;
        restoreDetails.textContent = '';

        var entityBox = document.createElement('div');
        entityBox.className = 'chips';
        renderEntityChips(entityBox, data.entityCounts || {});
        restoreDetails.appendChild(entityBox);

        if (data.unresolvedPlaceholders && data.unresolvedPlaceholders.length > 0) {
          var unresolvedBox = document.createElement('div');
          unresolvedBox.className = 'checks warn-check';
          var unresolvedTitle = document.createElement('strong');
          unresolvedTitle.textContent = '未解析占位符';
          unresolvedBox.appendChild(unresolvedTitle);
          var unresolvedText = document.createElement('div');
          unresolvedText.textContent = data.unresolvedPlaceholders.join('、');
          unresolvedBox.appendChild(unresolvedText);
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
            chip.className = 'chip ' + (column.check && column.check.valid ? 'ok' : 'bad');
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

        state.restorePreviewText = data.preview || '';
        renderHighlightedText(restorePreview, state.restorePreviewText);
        copyRestoreBtn.disabled = state.restorePreviewText.length === 0;
        state.restoreDownload = passed && data.outputBase64 ? {
          base64: data.outputBase64,
          fileName: data.outputFileName,
          mimeType: data.mimeType
        } : null;
        restoreDownload.disabled = !state.restoreDownload;
        restoreEmpty.classList.add('hidden');
        restoreResult.classList.remove('hidden');
        showToast(passed ? '还原完成' : '还原检查未通过', passed ? 'success' : 'error');
      }

      function renderAsk(data) {
        var passed = Boolean(data && data.gatePassed && data.answer !== null);
        setStatus(askStatus, passed ? 'COMPLETED' : 'BLOCKED', passed ? 'passed' : 'blocked');
        askBanner.className = 'leak-banner compact ' + (passed ? 'is-passed' : 'is-blocked');
        askMeta.textContent = data.fileName + ' · ' + data.kind + ' · ' + data.pack +
          (data.httpStatus ? ' · HTTP ' + data.httpStatus : '');
        renderViolations(askViolations, data.violations || []);
        state.askAnswer = passed ? data.answer : null;
        if (passed) {
          renderHighlightedText(askPreview, data.answer);
        } else {
          askPreview.textContent = '门禁未通过，未向模型端点发送任何内容。';
        }
        copyAskBtn.disabled = !state.askAnswer;
        state.askDownload = state.askAnswer ? {
          content: state.askAnswer,
          fileName: 'localveil-answer.txt',
          mimeType: 'text/plain;charset=utf-8'
        } : null;
        askDownload.disabled = !state.askDownload;
        askEmpty.classList.add('hidden');
        askResult.classList.remove('hidden');
        showToast(passed ? 'AI 问询完成，答案已在本地还原' : '门禁拦截，未调用模型', passed ? 'success' : 'error');
      }

      async function runRedact() {
        var caseId = caseInput.value.trim();
        clearError(redactError);
        if (!caseId) {
          notifyError(redactError, '请填写 Case ID。');
          return;
        }
        if (!state.redactFile && redactText.value.length === 0) {
          notifyError(redactError, '请上传文件或粘贴待脱敏文本。');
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
          notifyError(redactError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(redactBtn, false);
        }
      }

      async function runRestore() {
        var caseId = caseInput.value.trim();
        clearError(restoreError);
        if (!caseId) {
          notifyError(restoreError, '请填写需要还原的 Case ID。');
          return;
        }
        if (!state.restoreFile && restoreText.value.length === 0) {
          notifyError(restoreError, '请上传脱敏文件或粘贴包含占位符的 AI 回复。');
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
          notifyError(restoreError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(restoreBtn, false);
        }
      }

      async function runAsk() {
        var caseId = caseInput.value.trim();
        var prompt = askPrompt.value.trim();
        var endpoint = askEndpoint.value.trim();
        var model = askModel.value.trim();
        clearError(askError);
        if (!caseId) {
          notifyError(askError, '请填写 Case ID。');
          return;
        }
        if (!prompt) {
          notifyError(askError, '请填写提示词。');
          return;
        }
        if (!endpoint || !model) {
          notifyError(askError, '请填写模型端点与模型名。');
          return;
        }
        if (!state.askFile && askText.value.length === 0) {
          notifyError(askError, '请上传文件或粘贴待问询文本。');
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
          notifyError(askError, error && error.message ? error.message : String(error));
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
          caseCell.className = 'case-cell';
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
          return true;
        } catch (error) {
          showError(auditError, error && error.message ? error.message : String(error));
          return false;
        }
      }

      async function verifyAudit() {
        clearError(auditError);
        setBusy(auditVerify, true, '校验中…');
        try {
          var data = await getJson('/api/audit/verify');
          updateChain({ intact: data.intact, brokenAtSequence: data.brokenAtSequence }, data.entryCount);
          await refreshAudit();
          showToast(
            data.intact ? '哈希链完整（INTACT）' : '哈希链断裂于第 ' + data.brokenAtSequence + ' 条',
            data.intact ? 'success' : 'error'
          );
        } catch (error) {
          notifyError(auditError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(auditVerify, false);
        }
      }

      function openAuditDrawer() {
        auditOverlay.classList.remove('hidden');
        auditDrawer.classList.add('open');
        auditDrawer.setAttribute('aria-hidden', 'false');
        auditToggle.setAttribute('aria-expanded', 'true');
        syncBodyLock();
        void refreshAudit();
        setTimeout(function () { auditClose.focus(); }, 0);
      }

      function closeAuditDrawer() {
        auditDrawer.classList.remove('open');
        auditDrawer.setAttribute('aria-hidden', 'true');
        auditOverlay.classList.add('hidden');
        auditToggle.setAttribute('aria-expanded', 'false');
        syncBodyLock();
        auditToggle.focus();
      }

      function safeFileToken(value) {
        var token = String(value || 'case').replace(/[^A-Za-z0-9._-]+/g, '_');
        return token.length > 0 ? token : 'case';
      }

      function showReport(format, content, filename, scopeLabel) {
        state.report = {
          format: format,
          content: content,
          filename: filename,
          mimeType: format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8'
        };
        reportTitle.textContent = format === 'json' ? '合规报告 · JSON' : '合规报告 · Markdown';
        reportMeta.textContent = '范围：' + scopeLabel;
        reportPreview.textContent = content;
        reportModal.classList.remove('hidden');
        syncBodyLock();
        reportDownload.focus();
      }

      function closeReportModal() {
        if (reportModal.classList.contains('hidden')) {
          return;
        }
        reportModal.classList.add('hidden');
        syncBodyLock();
      }

      async function exportReport(format, button) {
        clearError(auditError);
        var allCases = Boolean(auditAllCases.checked);
        var caseId = caseInput.value.trim();
        if (!allCases && !caseId) {
          notifyError(auditError, '请先填写 Case ID，或勾选“导出全部案件”。');
          return;
        }
        var query = [];
        if (!allCases) {
          query.push('case=' + encodeURIComponent(caseId));
        }
        query.push('format=' + format);
        var path = '/api/audit/report?' + query.join('&');
        setBusy(button, true, '生成中…');
        try {
          var content;
          if (format === 'json') {
            var report = await getJson(path);
            content = JSON.stringify(report, null, 2);
          } else {
            content = await getText(path);
          }
          var scope = allCases ? 'all-cases' : safeFileToken(caseId);
          var extension = format === 'json' ? 'json' : 'md';
          var filename = 'localveil-compliance-' + scope + '.' + extension;
          showReport(format, content, filename, allCases ? '全部案件' : '当前 Case（' + caseId + '）');
        } catch (error) {
          notifyError(auditError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(button, false);
        }
      }

      function appendLicenseDetail(label, value) {
        var row = document.createElement('div');
        row.className = 'license-detail';
        var name = document.createElement('span');
        name.className = 'license-detail-label';
        name.textContent = label;
        var content = document.createElement('span');
        content.className = 'license-detail-value';
        content.textContent = value;
        row.appendChild(name);
        row.appendChild(content);
        licenseDetails.appendChild(row);
      }

      function renderDataDir() {
        var text = state.dataDir || '读取中…';
        if (auditDataDir) {
          auditDataDir.textContent = text;
        }
        if (licenseDataDir) {
          licenseDataDir.textContent = text;
        }
        var available = Boolean(state.dataDir);
        if (auditCopyDataDir) {
          auditCopyDataDir.disabled = !available;
        }
        if (licenseCopyDataDir) {
          licenseCopyDataDir.disabled = !available;
        }
      }

      async function refreshDataDir() {
        try {
          var data = await getJson('/api/health');
          if (data && typeof data.dataDir === 'string' && data.dataDir.length > 0) {
            state.dataDir = data.dataDir;
            renderDataDir();
          }
        } catch (error) {
          // The license-status request can still provide the path.
        }
      }

      function renderLicenseStatus(data) {
        var tier = data && typeof data.tier === 'string' ? data.tier : 'community';
        if (tier !== 'community' && tier !== 'pro' && tier !== 'team') {
          tier = 'community';
        }
        var license = data && data.license ? data.license : null;
        state.license = data || null;
        if (data && typeof data.dataDir === 'string' && data.dataDir.length > 0) {
          state.dataDir = data.dataDir;
          renderDataDir();
        }
        licenseStatusBtn.setAttribute('data-tier', tier);
        licensePillText.textContent = tierLabel(tier);
        setStatus(licenseTierBadge, tierLabel(tier), 'tier-' + tier);
        if (license) {
          licenseMeta.textContent = (license.holder || '已授权') + ' · ' +
            (license.expiresAt ? '至 ' + formatDate(license.expiresAt) : '永久有效');
        } else {
          licenseMeta.textContent = '未检测到授权 Key · Community 模式';
        }
        licenseDetails.textContent = '';
        if (license) {
          appendLicenseDetail('持有方', license.holder || '—');
          appendLicenseDetail('License ID', license.licenseId || '—');
          appendLicenseDetail('席位数', String(license.seats == null ? '—' : license.seats));
          appendLicenseDetail('签发时间', formatDate(license.issuedAt));
          appendLicenseDetail('到期时间', license.expiresAt ? formatDate(license.expiresAt) : '永久');
          if (license.features && license.features.length > 0) {
            appendLicenseDetail('特性', license.features.join(' · '));
          }
        } else {
          var note = document.createElement('div');
          note.className = 'license-detail-value';
          note.textContent = '当前使用 Community 模式：文本/日志/PDF 文本脱敏、门禁校验与单次内存会话。';
          licenseDetails.appendChild(note);
        }
        clearError(licenseError);
      }

      function renderLicenseError(message) {
        state.license = null;
        licenseStatusBtn.setAttribute('data-tier', 'error');
        licensePillText.textContent = '授权异常';
        setStatus(licenseTierBadge, '授权异常', 'blocked');
        licenseMeta.textContent = '无法读取当前授权状态';
        licenseDetails.textContent = message;
        showError(licenseError, message);
      }

      async function refreshLicenseStatus(showToastOnError) {
        try {
          var data = await getJson('/api/license');
          renderLicenseStatus(data);
          return true;
        } catch (error) {
          var message = error && error.message ? error.message : String(error);
          renderLicenseError(message);
          if (showToastOnError) {
            showToast('授权状态读取失败：' + message, 'error');
          }
          return false;
        }
      }

      function openLicenseModal() {
        licenseModal.classList.remove('hidden');
        syncBodyLock();
        void refreshLicenseStatus(false);
        setTimeout(function () { licenseKeyInput.focus(); }, 0);
      }

      function closeLicenseModal() {
        licenseModal.classList.add('hidden');
        syncBodyLock();
        licenseStatusBtn.focus();
      }

      async function activateLicense() {
        clearError(licenseError);
        var key = licenseKeyInput.value.trim();
        if (!key) {
          notifyError(licenseError, '请粘贴以 LV1. 开头的授权 Key。');
          return;
        }
        if (key.indexOf('LV1.') !== 0) {
          notifyError(licenseError, '授权 Key 格式无效：应以 LV1. 开头。');
          return;
        }
        setBusy(licenseActivateBtn, true, '验证中…');
        try {
          var data = await postJson('/api/license', { licenseKey: key });
          renderLicenseStatus(data);
          licenseKeyInput.value = '';
          showToast('授权已更新为 ' + tierLabel(data.tier), 'success');
          await refreshAudit();
        } catch (error) {
          notifyError(licenseError, error && error.message ? error.message : String(error));
        } finally {
          setBusy(licenseActivateBtn, false);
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
      askPrompt.addEventListener('input', saveSettings);
      askEndpoint.addEventListener('input', saveSettings);
      askModel.addEventListener('input', saveSettings);
      themeToggle.addEventListener('click', toggleTheme);

      configureDropzone($('redactDrop'), redactFileInput, selectRedactFile);
      configureDropzone($('restoreDrop'), restoreFileInput, selectRestoreFile);
      var askFileButton = document.querySelector('label[for="askFile"]');
      if (askFileButton) {
        askFileButton.addEventListener('click', function (event) {
          event.preventDefault();
          askFileInput.click();
        });
        askFileButton.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            askFileInput.click();
          }
        });
      }
      askFileInput.addEventListener('change', function () {
        if (askFileInput.files && askFileInput.files.length > 0) {
          selectAskFile(askFileInput.files[0]);
        }
        askFileInput.value = '';
      });

      redactText.addEventListener('input', function () {
        clearError(redactError);
        if (redactText.value.length > 0 && state.redactFile) {
          state.redactFile = null;
          redactFileChip.classList.add('hidden');
          redactFileChip.textContent = '';
        }
      });
      restoreText.addEventListener('input', function () {
        clearError(restoreError);
        if (restoreText.value.length > 0 && state.restoreFile) {
          state.restoreFile = null;
          restoreFileChip.classList.add('hidden');
          restoreFileChip.textContent = '';
        }
      });
      askText.addEventListener('input', function () {
        clearError(askError);
        if (askText.value.length > 0 && state.askFile) {
          state.askFile = null;
          askFileChip.classList.add('hidden');
          askFileChip.textContent = '';
        }
      });

      redactBtn.addEventListener('click', runRedact);
      restoreBtn.addEventListener('click', runRestore);
      askBtn.addEventListener('click', runAsk);
      redactDownload.addEventListener('click', function () {
        triggerDownload(state.redactDownload);
        if (state.redactDownload) {
          showToast('脱敏文件已开始下载', 'success');
        }
      });
      restoreDownload.addEventListener('click', function () {
        triggerDownload(state.restoreDownload);
        if (state.restoreDownload) {
          showToast('还原文件已开始下载', 'success');
        }
      });
      askDownload.addEventListener('click', function () {
        if (state.askDownload) {
          downloadTextFile(state.askDownload.fileName, state.askDownload.content, state.askDownload.mimeType);
          showToast('AI 回答已开始下载', 'success');
        }
      });
      copyRedactBtn.addEventListener('click', function () {
        copyText(state.redactSafeText, '脱敏文本');
      });
      copyRestoreBtn.addEventListener('click', function () {
        copyText(state.restorePreviewText, '还原文本');
      });
      copyAskBtn.addEventListener('click', function () {
        copyText(state.askAnswer, 'AI 回答');
      });
      auditCopyDataDir.addEventListener('click', function () {
        copyText(state.dataDir, '数据目录');
      });
      licenseCopyDataDir.addEventListener('click', function () {
        copyText(state.dataDir, '数据目录');
      });

      tabAsk.addEventListener('click', function () { activateTab('ask', true); });
      tabRestore.addEventListener('click', function () { activateTab('restore', true); });

      auditToggle.addEventListener('click', function () {
        if (auditDrawer.classList.contains('open')) {
          closeAuditDrawer();
        } else {
          openAuditDrawer();
        }
      });
      auditClose.addEventListener('click', closeAuditDrawer);
      auditOverlay.addEventListener('click', closeAuditDrawer);
      auditRefresh.addEventListener('click', function () {
        setBusy(auditRefresh, true, '刷新中…');
        refreshAudit().then(function (ok) {
          if (ok) {
            showToast('审计记录已刷新', 'info');
          }
        }).finally(function () {
          setBusy(auditRefresh, false);
        });
      });
      auditVerify.addEventListener('click', verifyAudit);
      auditExportMarkdown.addEventListener('click', function () {
        void exportReport('markdown', auditExportMarkdown);
      });
      auditExportJson.addEventListener('click', function () {
        void exportReport('json', auditExportJson);
      });

      licenseStatusBtn.addEventListener('click', openLicenseModal);
      licenseClose.addEventListener('click', closeLicenseModal);
      licenseActivateBtn.addEventListener('click', activateLicense);
      licenseModal.addEventListener('click', function (event) {
        if (event.target === licenseModal) {
          closeLicenseModal();
        }
      });

      reportClose.addEventListener('click', closeReportModal);
      reportCloseSecondary.addEventListener('click', closeReportModal);
      reportModal.addEventListener('click', function (event) {
        if (event.target === reportModal) {
          closeReportModal();
        }
      });
      reportDownload.addEventListener('click', function () {
        if (state.report) {
          downloadTextFile(state.report.filename, state.report.content, state.report.mimeType);
          showToast('合规报告已开始下载', 'success');
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') {
          return;
        }
        if (!licenseModal.classList.contains('hidden')) {
          closeLicenseModal();
          return;
        }
        if (!reportModal.classList.contains('hidden')) {
          closeReportModal();
          return;
        }
        if (auditDrawer.classList.contains('open')) {
          closeAuditDrawer();
        }
      });

      loadTheme();
      loadSettings();
      loadActiveTab();
      if (!caseInput.value.trim()) {
        caseInput.value = 'case-' + Math.random().toString(16).slice(2, 10);
      }
      applyPack(state.pack, false);
      saveSettings();
      renderDataDir();
      void refreshDataDir();
      void refreshAudit();
      void refreshLicenseStatus(false);
    })();
  </script>
</body>
</html>`;
