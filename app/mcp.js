'use strict';
// Servidor MCP mínimo por stdio (JSON-RPC 2.0, un mensaje por línea). EXPERIMENTAL.
// Sin dependencias: implementa initialize, ping, tools/list y tools/call.
// stdout queda reservado al protocolo; los diagnósticos van a stderr.

const readline = require('node:readline');
const { Sentinel, VERSION } = require('./core');
const { mcpToolList, callTool, AGENT_GUIDE } = require('./agent-tools');

const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

function createMcpHandler({ engine = new Sentinel(), cwd = process.cwd(), project } = {}) {
  let agent = 'agent'; // nombre del cliente MCP (clientInfo.name): "cambios desde tu última sesión" se marca por agente
  return function handle(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return msg && msg.id !== undefined ? { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32600, message: 'Invalid Request' } } : null;
    }
    const isNotification = msg.id === undefined;
    const reply = result => (isNotification ? null : { jsonrpc: '2.0', id: msg.id, result });
    const fail = (code, message) => (isNotification ? null : { jsonrpc: '2.0', id: msg.id, error: { code, message } });
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion;
        const client = String(msg.params?.clientInfo?.name || '').replace(/[^\w.-]/g, '').slice(0, 40);
        if (client) agent = client;
        return reply({
          protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'sentinel-fusion', version: VERSION },
          instructions: AGENT_GUIDE
        });
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: mcpToolList() });
      case 'tools/call': {
        const name = msg.params?.name;
        try {
          const out = callTool(engine, name, msg.params?.arguments || {}, { cwd, project, compact: true, log: true, agent });
          return reply({ content: [{ type: 'text', text: JSON.stringify(out) }], isError: false });
        } catch (err) {
          if (/Herramienta desconocida/.test(err.message)) return fail(-32602, err.message);
          return reply({ content: [{ type: 'text', text: String(err.message || err).slice(0, 600) }], isError: true });
        }
      }
      default:
        return fail(-32601, `Method not found: ${msg.method}`);
    }
  };
}

function startStdio(options = {}) {
  const handle = createMcpHandler(options);
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', line => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); return; }
    const batch = Array.isArray(msg) ? msg : [msg];
    const out = batch.map(m => { try { return handle(m); } catch (e) { return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32603, message: String(e.message || e) } }; } }).filter(Boolean);
    if (out.length) process.stdout.write(JSON.stringify(Array.isArray(msg) ? out : out[0]) + '\n');
  });
  rl.on('close', () => process.exit(0));
  process.stderr.write(`[sentinel-mcp] v${VERSION} listo (stdio)\n`);
}

if (require.main === module) startStdio();
module.exports = { createMcpHandler, startStdio };
