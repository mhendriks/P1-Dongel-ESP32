const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../cdn/DSMRindex.js`, 'utf8');
const langDir = `${__dirname}/../cdn/lang`;

// The 5.8.11 flow reads each language directly, without merging English.
// Preserve both the download question and the separate update confirmation.
async function legacyStartUpdateFlow(type) {
  if (confirm(t('lbl-download-popup-1'))) {
    await downloadFilesSequential(['/RNGdays.json', '/RNGhours.json', '/RNGmonths.json']);
  }
  if (confirm(t('lbl-download-popup-2'))) RemoteUpdate(type);
}

(async () => {
  for (const file of fs.readdirSync(langDir).filter(file => file.endsWith('.json'))) {
    const translations = JSON.parse(fs.readFileSync(`${langDir}/${file}`, 'utf8'));
    for (const key of ['lbl-download-popup-1', 'lbl-download-popup-2', 'dict_compileoptions']) {
      assert.ok(translations[key]?.trim(), `${file}: missing legacy key ${key}`);
    }
    for (const answers of [[true, true], [false, true], [true, false], [false, false]]) {
      const prompts = [], downloads = [], updates = [];
      const context = vm.createContext({
        t: key => translations[key] || key,
        confirm: message => { prompts.push(message); return answers[prompts.length - 1]; },
        downloadFilesSequential: async files => downloads.push(...files),
        RemoteUpdate: type => updates.push(type)
      });
      await vm.runInContext(`(${legacyStartUpdateFlow.toString()})('beta')`, context);
      assert.deepEqual(prompts, [translations['lbl-download-popup-1'], translations['lbl-download-popup-2']]);
      assert.deepEqual(downloads, answers[0] ? ['/RNGdays.json', '/RNGhours.json', '/RNGmonths.json'] : []);
      assert.deepEqual(updates, answers[1] ? ['beta'] : []);
    }
  }

  // Exercise the actual loader: version, local path and cache query must follow
  // the script URL, independently of the dongle page's URL.
  for (const scriptUrl of [
    'https://cdn.jsdelivr.net/gh/mhendriks/P1-Dongel-ESP32@5.11/cdn/DSMRindex.min.js',
    'https://cdn.jsdelivr.net/gh/mhendriks/P1-Dongel-ESP32@5.8.11/cdn/DSMRindex.js?v=123',
    'http://localhost:8080/cdn/DSMRindex.js?dev=1'
  ]) {
    const urls = [];
    const context = vm.createContext({
      URL, console, document: {currentScript: {src: scriptUrl}},
      fetch: async url => { urls.push(url); return {ok: true, json: async () => ({})}; }
    });
    vm.runInContext('let translations = {};', context);
    vm.runInContext(source.slice(source.indexOf('const URL_I18N =')), context);
    vm.runInContext('applyTranslations = () => {}; loadTranslations("nl");', context);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(urls, ['en', 'nl'].map(lang =>
      new URL(`lang/${lang}.json`, scriptUrl).href + new URL(scriptUrl).search));
  }
  console.log('Translation compatibility: all languages, legacy update choices and versioned/local URLs passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
