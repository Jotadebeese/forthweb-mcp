type LogLevel = "debug" | "info" | "warn" | "error";

function formatLine(level: LogLevel, message: string, meta?: unknown): string {
  const ts = new Date().toISOString();
  const suffix = meta !== undefined ? ` ${JSON.stringify(meta)}` : "";
  return `[${ts}] [forthweb-mcp] [${level}] ${message}${suffix}\n`;
}

/**
 * Stdio MCP transports reserve stdout strictly for JSON-RPC frames.
 * Route all server diagnostics through stderr.
 */
export const logger = {
  debug(message: string, meta?: unknown): void {
    if (process.env.FORTHWEB_DEBUG === "1") {
      process.stderr.write(formatLine("debug", message, meta));
    }
  },
  info(message: string, meta?: unknown): void {
    process.stderr.write(formatLine("info", message, meta));
  },
  warn(message: string, meta?: unknown): void {
    process.stderr.write(formatLine("warn", message, meta));
  },
  error(message: string, meta?: unknown): void {
    process.stderr.write(formatLine("error", message, meta));
  },
};
