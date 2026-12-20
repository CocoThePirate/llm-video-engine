// The plugin files agree with the repo, and videos go where LVE_OUTPUT says.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT } from '../src/pipeline.js';

const read = (f) => JSON.parse(readFileSync(join(ROOT, f), 'utf8'));

test('the plugin points to files that exist', () => {
  const plugin = read('.claude-plugin/plugin.json'), [entry] = read('.claude-plugin/marketplace.json').plugins, server = plugin.mcpServers[plugin.name];
  assert.equal(entry.name, plugin.name); assert.ok(read('.mcp.json').mcpServers[plugin.name], 'the same name, so that the plugin does not start two servers');
  assert.ok(existsSync(join(ROOT, server.args[0].replace('${CLAUDE_PLUGIN_ROOT}', '.')))); assert.ok(existsSync(join(ROOT, plugin.skills[0], 'create-video', 'SKILL.md')));
});

test('videos go to the folder in LVE_OUTPUT, and only those there are replaced', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'lve-')), dir = join(base, 'llm-videos'), client = new Client({ name: 'plugin', version: '1' }); t.after(async () => { await client.close(); rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')], env: { ...process.env, LVE_OUTPUT: dir } }));
  const make = async (output) => JSON.parse((await client.callTool({ name: 'create_video', arguments: { scene: { dur: 0.2, size: [64, 64], el: [{ t: 'circle', r: 9, x: 32, y: 32 }] }, output } })).content[0].text).path;
  assert.equal(await make('a.mp4'), join(dir, 'a.mp4')); assert.equal(await make('a.mp4'), join(dir, 'a.mp4')); assert.ok((await make()).startsWith(dir)); assert.ok(existsSync(join(dir, 'a.mp4')));
});
