// Checks that keep the extension package consistent:
// every file the manifest points to exists, both languages have the same
// strings, and every string used in the code is defined.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const locales = {
  en: JSON.parse(read('_locales/en/messages.json')),
  tr: JSON.parse(read('_locales/tr/messages.json')),
};

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );
}

test('manifest and package.json versions match', () => {
  assert.equal(manifest.version, JSON.parse(read('package.json')).version);
});

test('every file referenced by the manifest exists', () => {
  const refs = [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.background.service_worker,
    manifest.options_ui.page,
    manifest.action.default_popup,
    ...manifest.content_scripts.flatMap((c) => [...c.js, ...(c.css || [])]),
  ];
  for (const ref of refs) assert.ok(fs.existsSync(path.join(root, ref)), 'missing ' + ref);
});

for (const page of ['src/options/options.html', 'src/popup/popup.html']) {
  test('every script, stylesheet and image in ' + page + ' exists', () => {
    const html = read(page);
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    for (const ref of refs) {
      assert.ok(fs.existsSync(path.join(root, path.dirname(page), ref)), 'missing ' + ref);
    }
  });
}

test('the bundled font files exist', () => {
  const css = read('src/fonts/fonts.css');
  for (const m of css.matchAll(/url\('([^']+)'\)/g)) {
    assert.ok(fs.existsSync(path.join(root, 'src/fonts', m[1])), 'missing ' + m[1]);
  }
});

test('English and Turkish define the same keys and placeholders', () => {
  assert.deepEqual(Object.keys(locales.tr).sort(), Object.keys(locales.en).sort());
  for (const key of Object.keys(locales.en)) {
    const en = Object.keys(locales.en[key].placeholders || {}).sort();
    const tr = Object.keys(locales.tr[key].placeholders || {}).sort();
    assert.deepEqual(tr, en, 'placeholders differ for ' + key);
  }
});

test('every message used in the code exists', () => {
  const used = new Set();
  for (const file of walk('src')) {
    const text = read(file);
    for (const m of text.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of text.matchAll(/data-i18n(?:-title|-placeholder)?="([A-Za-z0-9_]+)"/g)) used.add(m[1]);
    for (const m of text.matchAll(/notice\(\)\s*{[\s\S]*?}/g)) {
      for (const k of m[0].matchAll(/return '([A-Za-z0-9_]+)'/g)) used.add(k[1]);
    }
  }
  for (const m of read('manifest.json').matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(m[1]);
  // Keys built dynamically in the code.
  for (const k of ['statusLearned', 'statusShaky', 'statusNew', 'optImportErrorJson', 'optImportErrorFormat', 'optImportErrorVersion']) {
    used.add(k);
  }
  const missing = [...used].filter((k) => !(k in locales.en));
  assert.deepEqual(missing, []);
});

test('store listing limits: name ≤ 75 and description ≤ 132 characters', () => {
  for (const lang of Object.keys(locales)) {
    assert.ok(locales[lang].extName.message.length <= 75, lang + ' name too long');
    assert.ok(locales[lang].extDescription.message.length <= 132, lang + ' description too long');
  }
});
