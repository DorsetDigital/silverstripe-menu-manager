// Verify every editor locale has the same translation keys and placeholders.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const locales = ['en', 'de', 'nl'];
const editor = fs.readFileSync('client/dist/editor.js', 'utf8');
const usedKeys = new Set([...editor.matchAll(/\bt\('([A-Z_]+)',/g)].map(m => 'DDMenuManager.' + m[1]));

function dictionaryFor(locale) {
  let dictionary;
  vm.runInNewContext(fs.readFileSync(`client/lang/${locale}.js`, 'utf8'), {
    ss: { i18n: { addDictionary(language, values) {
      assert.equal(language, locale);
      dictionary = values;
    } } },
  });
  assert.ok(dictionary, `Missing ${locale} dictionary`);
  return dictionary;
}
const english = dictionaryFor('en');
assert.deepEqual([...Object.keys(english)].sort(), [...usedKeys].sort());
const placeholders = value => [...value.matchAll(/\{([a-z]+)\}/g)].map(m => m[1]).sort();

const phpFiles = [
  'src/Admin/MenuManagerAdmin.php',
  'src/Model/Menu.php',
  'src/Model/MenuItem.php',
  'src/Service/MenuStateService.php',
];
const phpKeys = new Set();
for (const file of phpFiles) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/_t\('DDMenuManager\.([A-Z_]+)'/g)) phpKeys.add(match[1]);
}
const yamlKeys = source => [...source.matchAll(/^    ([A-Z_]+):/gm)].map(m => m[1]);
const englishPHP = yamlKeys(fs.readFileSync('lang/en.yml', 'utf8')).filter(k => k !== 'MENUTITLE');
assert.deepEqual(englishPHP.sort(), [...phpKeys].sort());

for (const locale of locales) {
  const dictionary = dictionaryFor(locale);
  assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(english).sort(),
    `Missing or extra JavaScript keys in ${locale}`);
  for (const [key, value] of Object.entries(dictionary)) {
    assert.equal(typeof value, 'string');
    assert.ok(value.trim(), `Empty value for ${locale}:${key}`);
    assert.deepEqual(placeholders(value), placeholders(english[key]),
      `Placeholder mismatch in ${locale}:${key}`);
  }
  const yaml = fs.readFileSync(`lang/${locale}.yml`, 'utf8');
  assert.deepEqual(yamlKeys(yaml).filter(k => k !== 'MENUTITLE').sort(), englishPHP,
    `Missing or extra PHP keys in ${locale}`);
  assert.match(yaml, /^    MENUTITLE: /m, `Missing CMS menu title for ${locale}`);
}
console.log(`i18n coverage: ${Object.keys(english).length} JS and ${phpKeys.size} PHP keys in ${locales.join(', ')}.`);
