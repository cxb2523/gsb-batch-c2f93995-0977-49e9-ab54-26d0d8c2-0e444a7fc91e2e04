import { Editor } from './editor.js';
import { Viewport } from './viewport.js';
import { UI } from './ui.js';
import { createMCP } from './mcp.js';

const boot = document.getElementById('boot');
const sub = document.getElementById('boot-sub');

async function start() {
  const ed = new Editor();
  try {
    await ed.boot();
    sub.textContent = 'Building editor…';
    const ui = new UI(ed, (wrap) => { ed.attachRenderer(wrap.querySelector('#gl')); return new Viewport(ed, wrap); });
    ui.init();

    const mcp = createMCP(ed, ui);
    ui.mcp = mcp; ui.renderMCP();
    window.RuneFlora = {
      version: ed.wasm.version(),
      editor: ed,
      viewport: ui.vp,
      mcp: { list: mcp.list, call: mcp.call, guide: mcp.guide, handle: mcp.handle, request: mcp.request, serverInfo: mcp.serverInfo, transports: mcp.transports },
      help: () => mcp.guide(),
    };
    ed.log('info', `MCP server (in-browser, protocol ${mcp.protocol}): ${mcp.tools.length} tools · transports: direct, postMessage, BroadcastChannel('runeflora-mcp')${mcp.webmcpStatus === 'registered' ? ', WebMCP' : ''}.`);
    document.querySelector('.mcp-dot').classList.add('on');
    boot.classList.add('gone'); setTimeout(() => boot.remove(), 400);
    setTimeout(() => ui.vp.frameAll(), 60);
  } catch (e) {
    sub.textContent = 'Failed to start: ' + e.message;
    console.error(e);
  }
}

start();
