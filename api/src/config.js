'use strict';

const fs = require('node:fs');

// Docker secrets are mounted as files under /run/secrets. For any setting X,
// X_FILE points at such a file and wins over a plain X environment variable,
// the same convention the official mongo and postgres images use.
function readSetting(name, env) {
  const file = env[`${name}_FILE`];
  if (file) {
    return fs.readFileSync(file, 'utf8').trim();
  }
  return env[name];
}

function loadConfig(env = process.env) {
  const host = env.MONGO_HOST || 'mongo:27017';
  const user = readSetting('MONGO_USER', env);
  const password = readSetting('MONGO_PASSWORD', env);

  if (!user || !password) {
    throw new Error('MONGO_USER and MONGO_PASSWORD (or MONGO_PASSWORD_FILE) must be set');
  }

  const poolSize = Number.parseInt(env.MONGO_POOL_SIZE || '10', 10);
  if (!Number.isInteger(poolSize) || poolSize < 1) {
    throw new Error('MONGO_POOL_SIZE must be a positive integer');
  }

  return {
    port: Number.parseInt(env.PORT || '3000', 10),
    dbName: env.DB_NAME || 'demo',
    version: env.APP_VERSION || 'dev',
    mongoPoolSize: poolSize,
    // Passwords generated with openssl can contain / + = characters,
    // which break a connection string unless they are encoded.
    mongoUri: `mongodb://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}/?authSource=admin`,
  };
}

module.exports = { loadConfig };
