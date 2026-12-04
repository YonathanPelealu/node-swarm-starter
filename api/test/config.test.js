'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');

test('reads the password from a secret file and URL-encodes it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const file = path.join(dir, 'mongo_password');
  fs.writeFileSync(file, 'a/b+c=\n');

  const config = loadConfig({ MONGO_USER: 'root', MONGO_PASSWORD_FILE: file });

  assert.strictEqual(
    config.mongoUri,
    'mongodb://root:a%2Fb%2Bc%3D@mongo:27017/?authSource=admin',
  );
});

test('the _FILE variant wins over the plain variable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const file = path.join(dir, 'mongo_password');
  fs.writeFileSync(file, 'from-file');

  const config = loadConfig({
    MONGO_USER: 'root',
    MONGO_PASSWORD: 'from-env',
    MONGO_PASSWORD_FILE: file,
  });

  assert.match(config.mongoUri, /root:from-file@/);
});

test('fails fast when credentials are missing', () => {
  assert.throws(() => loadConfig({ MONGO_USER: 'root' }), /MONGO_PASSWORD/);
});

test('rejects an invalid pool size', () => {
  assert.throws(
    () => loadConfig({ MONGO_USER: 'u', MONGO_PASSWORD: 'p', MONGO_POOL_SIZE: '0' }),
    /MONGO_POOL_SIZE/,
  );
});
