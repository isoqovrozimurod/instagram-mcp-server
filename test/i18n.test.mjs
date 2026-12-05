// Unit tests of the page translations.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fromAcceptLanguage, LANGS, messages } from '../dist/http/i18n.js';

describe('translations', () => {
  it('every language has every text, with the same arguments', () => {
    const en = messages('en');
    for (const lang of LANGS) {
      const m = messages(lang);
      assert.deepEqual(Object.keys(m).sort(), Object.keys(en).sort(), lang);
      for (const [key, value] of Object.entries(m)) {
        assert.equal(typeof value, typeof en[key], `${lang}.${key}`);
        if (typeof value === 'function') {
          assert.equal(value.length, en[key].length, `${lang}.${key} arguments`);
          assert.ok(value('X', 'Y').includes('X'), `${lang}.${key} uses its argument`);
        } else {
          assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
        }
      }
    }
  });

  it('Russian and Uzbek are really translated', () => {
    const same = (lang) =>
      Object.entries(messages(lang)).filter(([k, v]) => typeof v === 'string' && v === messages('en')[k] && !/^[A-Z_]+$/.test(v) && k !== 'homeTitle');
    assert.deepEqual(same('ru'), []);
    assert.deepEqual(same('uz'), []);
  });

  it('reads Accept-Language', () => {
    assert.equal(fromAcceptLanguage('ru-RU,ru;q=0.9,en-US;q=0.8'), 'ru');
    assert.equal(fromAcceptLanguage('de-DE,uz;q=0.7,en;q=0.5'), 'uz');
    assert.equal(fromAcceptLanguage('en;q=0.4, ru;q=0.6'), 'ru');
    assert.equal(fromAcceptLanguage('uz-Latn-UZ'), 'uz');
    assert.equal(fromAcceptLanguage('ru;q=0, en'), 'en');
    assert.equal(fromAcceptLanguage('de,fr'), undefined);
    assert.equal(fromAcceptLanguage('*'), undefined);
    assert.equal(fromAcceptLanguage(undefined), undefined);
  });
});
