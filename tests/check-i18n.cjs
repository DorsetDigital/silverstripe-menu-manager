// Validate source translation keys against the published English catalogues.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const editor = fs.readFileSync('client/dist/editor.js', 'utf8');
const jsKeys = [...editor.matchAll(/\bt\('([A-Z_]+)',/g)].map(match => 'DDMenuManager.' + match[1]);
let dictionary;
vm.runInNewContext(fs.readFileSync('client/lang/en.js', 'utf8'), {
  ss: { i18n: { addDictionary(locale, values) {
    assert.equal(locale, 'en');
    dictionary = values;
  } } },
});
assert.ok(dictionary, 'English JavaScript dictionary was not registered');
for (const key of jsKeys) {
  assert.ok(Object.hasOwn(dictionary, key), 'Missing JavaScript translation: ' + key);
  assert.ok(dictionary[key], 'Empty JavaScript translation: ' + key);
}
const unreferenced = Object.keys(dictionary).filter(key => !jsKeys.includes(key));
assert.deepEqual(unreferenced, [], 'Unreferenced JavaScript translations');

const phpFiles = [
  'src/Admin/MenuManagerAdmin.php',
  'src/Model/Menu.php',
  'src/Model/MenuItem.php',
  'src/Service/MenuStateService.php',
];
const phpKeys = new Set();
for (const file of phpFiles) {
  const content = fs.readFileSync(file, 'utf8');
  for (const match of content.matchAll(/_t\('DDMenuManager\.([A-Z_]+)'/g)) {
    phpKeys.add(match[1]);
  }
}
const yaml = fs.readFileSync('lang/en.yml', 'utf8');
for (const key of phpKeys) {
  assert.match(yaml, new RegExp('^    ' + key + ':', 'm'), 'Missing PHP translation: ' + key);
}
assert.match(yaml, /MENUTITLE: 'Menus'/);
console.log('Translation catalogues: ' + jsKeys.length + ' JS usages, ' + phpKeys.size + ' PHP keys covered.');
