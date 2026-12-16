import { mkdirSync } from 'node:fs';

import {
  startWorkbenchServer,
  type WorkbenchServerOptions,
} from '@localveil/web';

export interface DesktopServerOptions
  extends Omit<WorkbenchServerOptions, 'port'> {
  /** Writable per-user data directory for vaults, keys and audit logs. */
  dataDir: string;
  /** Defaults to 0 so the OS assigns a free 127.0.0.1 port. */
  port?: number;
}

export interface DesktopServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

/**
 * Starts the existing LocalVeil workbench server with desktop-safe defaults:
 * an OS-assigned loopback port and an explicit writable data directory.
 */
export async function startDesktopServer(
  options: DesktopServerOptions,
): Promise<DesktopServer> {
  if (typeof options.dataDir !== 'string' || options.dataDir.trim().length === 0) {
    throw new TypeError('dataDir must be a non-empty writable directory path');
  }
  mkdirSync(options.dataDir, { recursive: true });

  const workbench = await startWorkbenchServer({
    ...options,
    dataDir: options.dataDir,
    port: options.port ?? 0,
  });

  return {
    url: workbench.url,
    port: workbench.port,
    close: () => workbench.close(),
  };
}
