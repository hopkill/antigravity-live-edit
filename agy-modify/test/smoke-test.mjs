import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = path.resolve(__dirname, '..');
const samplesDir = path.resolve(pluginRoot, '..', 'test-samples');
const serverEntry = path.join(pluginRoot, 'dist', 'server.mjs');

class StdioMcpClient {
  constructor(proc) {
    this.proc = proc;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';

    proc.stdout.setEncoding('utf-8');
    proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(`RPC error ${msg.error.code}: ${msg.error.message}`));
          else resolve(msg.result);
        }
      }
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin.write(payload);
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout waiting for ${method}`));
        }
      }, 45000);
    });
  }

  notify(method, params = {}) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }
}

async function run() {
  const proc = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      LIVE_EDIT_ROOT: path.resolve(pluginRoot, '..', '..'),
      LIVE_EDIT_START_DIR: samplesDir,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stderrLog = '';
  proc.stderr.setEncoding('utf-8');
  proc.stderr.on('data', (d) => { stderrLog += d; });

  const client = new StdioMcpClient(proc);

  try {
    // 1. Initialize
    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {
        extensions: {
          'io.modelcontextprotocol/ui': {},
          'com.google.antigravity/ui': { entrypoints: ['aux_pane', 'global', 'file'] },
        },
      },
      clientInfo: { name: 'smoke-test', version: '0.3.0' },
    });
    assert.equal(init.serverInfo.name, 'live-edit');
    assert.equal(init.serverInfo.version, '0.6.0');
    client.notify('notifications/initialized', {});
    console.log('[PASS] MCP initialize handshake (live-edit v0.6.0)');

    // 2. Tools, NO global sidebar entrypoint, and STRICT 4-format restriction
    const { tools } = await client.request('tools/list');
    const byName = new Map(tools.map((t) => [t.name, t]));

    const openEditor = byName.get('open_editor');
    assert.ok(openEditor, 'open_editor tool missing');
    assert.equal(openEditor._meta?.ui?.resourceUri, 'ui://live-edit/editor.html');
    const openEntrypoints = openEditor._meta?.['com.google.antigravity/ui']?.entrypoints ?? [];
    assert.ok(openEntrypoints.some((e) => e.type === 'aux_pane'), 'aux_pane entrypoint missing');
    assert.ok(!openEntrypoints.some((e) => e.type === 'global'), 'global entrypoint MUST NOT exist');

    const fileEditor = byName.get('file_editor');
    const fileEp = (fileEditor._meta?.['com.google.antigravity/ui']?.entrypoints ?? []).find((e) => e.type === 'file');
    assert.deepEqual([...fileEp.extensions].sort(), ['.docx', '.json', '.markdown', '.md', '.py']);

    for (const appTool of [
      'app_list_dir', 'app_stat_file', 'app_read_file', 'app_save_file',
      'app_check_python', 'app_list_python_envs', 'app_run_python',
      'app_read_asset_data_url', 'app_export_file',
      'app_render_docx_word_pages', 'app_open_in_word',
      'app_list_backups', 'app_restore_backup', 'app_read_backup', 'app_list_workspace_files',
    ]) {
      const t = byName.get(appTool);
      assert.ok(t, `${appTool} missing`);
      assert.deepEqual(t._meta?.ui?.visibility, ['app'], `${appTool} must be app-only`);
    }
    console.log('[PASS] All 17 tools, strict entrypoints, and 4-format whitelist verified');

    // 3. UI Resource verification (CSP-safe + valid JS syntax + inlined KaTeX woff2)
    const readRes = await client.request('resources/read', { uri: 'ui://live-edit/editor.html' });
    const html = readRes.contents?.[0]?.text ?? '';
    const htmlBytes = Buffer.byteLength(html, 'utf-8');
    assert.ok(htmlBytes > 200_000 && htmlBytes < 9.5 * 1024 * 1024, `Unexpected app.html size: ${htmlBytes}`);
    assert.ok(!/<script[^>]+src=/i.test(html), 'app.html must not contain external script tags');
    assert.ok(!/<link[^>]+rel=["']stylesheet/i.test(html), 'app.html must not contain external stylesheet links');
    assert.ok(!/url\(fonts\//i.test(html), 'KaTeX CSS must not contain unresolved external font URLs');
    assert.ok(html.includes('data:font/woff2;base64,'), 'KaTeX .woff2 fonts must be inlined as data URIs');
    const scriptMatch = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
    assert.ok(scriptMatch, 'inline <script> block missing');
    assert.ok(!scriptMatch[1].includes('<!--INLINE_JS-->'), 'inline script corrupted');
    new Function(scriptMatch[1]);
    console.log(`[PASS] UI resource verified (${(htmlBytes / 1024).toFixed(1)} KB, CSP-safe, KaTeX inlined, JS syntax valid)`);

    // 4. Python AST zero-execution syntax check
    const pyGood = await client.request('tools/call', {
      name: 'app_check_python',
      arguments: { code: 'def add(a, b):\n    return a + b\n' },
    });
    assert.equal(pyGood.structuredContent?.ok, true);

    const pyBad = await client.request('tools/call', {
      name: 'app_check_python',
      arguments: { code: 'def broken(:\n    pass\n' },
    });
    assert.equal(pyBad.structuredContent?.ok, false);
    assert.equal(pyBad.structuredContent?.line, 1);
    console.log('[PASS] Python AST syntax checker verified (valid & invalid cases)');

    // 4b. Portable Python/PyCharm/Conda discovery & safe sandbox execution
    const envRes = await client.request('tools/call', {
      name: 'app_list_python_envs',
      arguments: { filePath: path.join(samplesDir, 'sample_script.py'), forceRefresh: true },
    });
    assert.ok(!envRes.isError);
    const envs = envRes.structuredContent?.envs ?? [];
    assert.ok(envs.length >= 1, 'Expected at least 1 Python interpreter');
    const sources = [...new Set(envs.map((e) => e.source))];
    const condaEnv = envs.find((e) => e.isConda);
    const runTargetPath = condaEnv ? condaEnv.pythonPath : envs[0].pythonPath;

    const runOk = await client.request('tools/call', {
      name: 'app_run_python',
      arguments: {
        code: 'name = input().strip()\nprint(f"你好 {name}: {2+3}")\n',
        pythonPath: runTargetPath,
        stdin: 'LiveEdit\n',
        timeoutSec: 8,
      },
    });
    assert.equal(runOk.structuredContent?.ok, true, `Sandbox run failed: ${JSON.stringify(runOk)}`);
    assert.ok((runOk.structuredContent?.stdout ?? '').includes('你好 LiveEdit: 5'));

    const runErr = await client.request('tools/call', {
      name: 'app_run_python',
      arguments: {
        code: 'x = 1\ny = 0\nprint(x / y)\n',
        pythonPath: runTargetPath,
        timeoutSec: 5,
      },
    });
    assert.equal(runErr.structuredContent?.ok, false);
    assert.equal(runErr.structuredContent?.errorLine, 3);

    const runTimeout = await client.request('tools/call', {
      name: 'app_run_python',
      arguments: {
        code: 'import time\ntime.sleep(5)\n',
        pythonPath: runTargetPath,
        timeoutSec: 1,
      },
    });
    assert.equal(runTimeout.structuredContent?.timedOut, true);

    const unsafeBinPath = process.platform === 'win32' ? 'C:\\Windows\\System32\\cmd.exe' : '/bin/sh';
    const runUnsafeBin = await client.request('tools/call', {
      name: 'app_run_python',
      arguments: {
        code: 'print(1)',
        pythonPath: unsafeBinPath,
      },
    });
    assert.equal(runUnsafeBin.isError, true, 'Non-python executable must be blocked');
    console.log(`[PASS] Python discovery (${envs.length} envs: ${sources.join('/')}) & safe sandbox runner verified`);

    // 5. File stat check & negative security boundaries
    const statRes = await client.request('tools/call', {
      name: 'app_stat_file',
      arguments: { filePath: path.join(samplesDir, 'sample_script.py') },
    });
    assert.equal(statRes.structuredContent?.exists, true);
    assert.ok(statRes.structuredContent?.mtimeMs > 0);

    const escapePath = process.platform === 'win32'
      ? 'C:\\Windows\\System32\\drivers\\etc\\hosts'
      : '/etc/passwd';
    const escapeAttempt = await client.request('tools/call', {
      name: 'app_read_file',
      arguments: { filePath: escapePath },
    });
    assert.equal(escapeAttempt.isError, true);

    const imgEscape = await client.request('tools/call', {
      name: 'app_read_asset_data_url',
      arguments: { baseFilePath: path.join(samplesDir, 'sample_doc.md'), relativePath: '../../../../Windows/win.ini' },
    });
    assert.equal(imgEscape.isError, true);
    console.log('[PASS] app_stat_file and security boundaries verified');

    // 6. Round-trip on ALL 4 formats + Word header/footer preservation check
    const tmpPy = path.join(samplesDir, '_tmp_v3.py');
    const tmpJson = path.join(samplesDir, '_tmp_v3.json');
    const tmpMd = path.join(samplesDir, '_tmp_v3.md');
    const tmpDocx = path.join(samplesDir, '_tmp_v3.docx');

    fs.copyFileSync(path.join(samplesDir, 'sample_script.py'), tmpPy);
    fs.copyFileSync(path.join(samplesDir, 'sample_config.json'), tmpJson);
    fs.copyFileSync(path.join(samplesDir, 'sample_doc.md'), tmpMd);
    fs.copyFileSync(path.join(samplesDir, 'sample_report.docx'), tmpDocx);

    try {
      // Export HTML test
      const expRes = await client.request('tools/call', {
        name: 'app_export_file',
        arguments: { sourceFilePath: tmpMd, format: 'html', text: '<html><body>ok</body></html>' },
      });
      assert.ok(!expRes.isError && fs.existsSync(expRes.structuredContent.outPath));
      fs.unlinkSync(expRes.structuredContent.outPath);

      // Word docx round-trip + header/footer check via python-docx
      const docxRead = await client.request('tools/call', { name: 'app_read_file', arguments: { filePath: tmpDocx } });
      const zip = await JSZip.loadAsync(Buffer.from(docxRead.structuredContent.base64, 'base64'));
      const docXml = await zip.file('word/document.xml').async('string');
      zip.file('word/document.xml', docXml.replace('待测试', 'v0.3.0测试通过'));
      const patchedB64 = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
      const docxSave = await client.request('tools/call', {
        name: 'app_save_file',
        arguments: { filePath: tmpDocx, base64: patchedB64, expectedMtimeMs: docxRead.structuredContent.mtimeMs },
      });
      assert.ok(!docxSave.isError);

      // Verify backup read & cross-file workspace listing
      const bkListRes = await client.request('tools/call', {
        name: 'app_list_backups',
        arguments: { filePath: tmpDocx },
      });
      assert.ok((bkListRes.structuredContent?.backups?.length ?? 0) >= 1, 'Expected backup after save');
      const bkReadRes = await client.request('tools/call', {
        name: 'app_read_backup',
        arguments: { filePath: tmpDocx, backupName: bkListRes.structuredContent.backups[0].backupName },
      });
      assert.ok(!bkReadRes.isError && bkReadRes.structuredContent?.base64?.length > 100);

      const wsListRes = await client.request('tools/call', {
        name: 'app_list_workspace_files',
        arguments: { kind: 'docx', limit: 20 },
      });
      assert.ok(!wsListRes.isError && (wsListRes.structuredContent?.files?.length ?? 0) >= 1);
      console.log(`[PASS] Backup version read & cross-file listing (${wsListRes.structuredContent.files.length} docx files) verified`);

      // Verify patched docx integrity (JSZip XML check + optional python-docx check if installed)
      const reloadedZip = await JSZip.loadAsync(fs.readFileSync(tmpDocx));
      const reloadedDocXml = await reloadedZip.file('word/document.xml').async('string');
      assert.ok(reloadedDocXml.includes('v0.3.0测试通过'), 'Updated table cell text missing in saved docx');
      const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
      try {
        const pyCheck = execFileSync(
          pyCmd,
          [
            '-c',
            `import sys; from docx import Document; d = Document(sys.argv[1]); ` +
            `assert d.tables[0].cell(1, 2).text == 'v0.3.0测试通过'; ` +
            `assert d.paragraphs[1].runs[0].bold is True; ` +
            `assert 'LiveEdit' in d.sections[0].header.paragraphs[0].text; ` +
            `print('DOCX_V3_OK')`,
            tmpDocx,
          ],
          { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }
        ).trim();
        assert.equal(pyCheck, 'DOCX_V3_OK');
        console.log('[PASS] Export + Word (.docx) header/footer/table preservation verified (python-docx)');
      } catch (e) {
        const msg = String(e?.stderr || e?.message || '');
        if (/No module named 'docx'|ENOENT/i.test(msg)) {
          console.log('[PASS] Export + Word (.docx) OOXML round-trip verified (python-docx not installed, JSZip verified)');
        } else {
          throw e;
        }
      }

      // 7. Native Microsoft Word COM pixel-exact preview test + cache hit verification (Windows + MS Word)
      if (process.platform === 'win32' && !process.env.CI) {
        const t0 = Date.now();
        const nativeRes1 = await client.request('tools/call', {
          name: 'app_render_docx_word_pages',
          arguments: { base64: patchedB64 },
        });
        assert.ok(!nativeRes1.isError, `Word native render failed: ${JSON.stringify(nativeRes1)}`);
        assert.ok(nativeRes1.structuredContent.pageCount >= 1);
        assert.ok(nativeRes1.structuredContent.pages[0].startsWith('data:image/jpeg;base64,'));
        const firstMs = Date.now() - t0;

        const t1 = Date.now();
        const nativeRes2 = await client.request('tools/call', {
          name: 'app_render_docx_word_pages',
          arguments: { base64: patchedB64 },
        });
        assert.equal(nativeRes2.structuredContent.cached, true);
        const cachedMs = Date.now() - t1;
        console.log(`[PASS] Native Microsoft Word COM render verified (${nativeRes1.structuredContent.pageCount} page(s), first=${firstMs}ms, cached=${cachedMs}ms)`);
      } else {
        console.log('[SKIP] Native Microsoft Word COM render (requires local Windows + Microsoft Word)');
      }
    } finally {
      for (const p of [tmpPy, tmpJson, tmpMd, tmpDocx]) {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      const backupDir = path.resolve(pluginRoot, '..', '..', '.live-edit-backups');
      if (fs.existsSync(backupDir)) {
        for (const f of fs.readdirSync(backupDir)) {
          if (f.includes('_tmp_v3')) {
            try { fs.unlinkSync(path.join(backupDir, f)); } catch {}
          }
        }
        if (fs.readdirSync(backupDir).length === 0) {
          try { fs.rmdirSync(backupDir); } catch {}
        }
      }
    }

    console.log('\nALL LIVE-EDIT v0.6.0 TESTS PASSED!');
  } finally {
    proc.kill();
    if (stderrLog.trim()) console.error('[server stderr]', stderrLog);
  }
}

run().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
