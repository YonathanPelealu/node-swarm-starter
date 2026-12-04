'use strict';

const os = require('node:os');
const express = require('express');
const { MongoClient } = require('mongodb');
const { loadConfig } = require('./config');

const config = loadConfig();
const client = new MongoClient(config.mongoUri, {
  maxPoolSize: config.mongoPoolSize,
  serverSelectionTimeoutMS: 2000,
});

const app = express();
app.use(express.json({ limit: '10kb' }));

let shuttingDown = false;

// Used by the Docker HEALTHCHECK. Swarm only routes traffic to tasks that
// report healthy, and a rolling update waits for the new task to pass this
// before stopping the old one.
app.get('/health', async (req, res) => {
  if (shuttingDown) {
    return res.status(503).json({ status: 'shutting_down' });
  }
  try {
    await client.db('admin').command({ ping: 1 });
    return res.json({ status: 'ok' });
  } catch {
    return res.status(503).json({ status: 'mongo_unreachable' });
  }
});

// hostname is the container id, so repeated requests show which replica answered.
app.get('/', (req, res) => {
  res.json({ service: 'api', version: config.version, servedBy: os.hostname() });
});

app.get('/notes', async (req, res, next) => {
  try {
    const notes = await client
      .db(config.dbName)
      .collection('notes')
      .find()
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    res.json(notes);
  } catch (err) {
    next(err);
  }
});

app.post('/notes', async (req, res, next) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 500) {
    return res.status(400).json({ error: 'text must be between 1 and 500 characters' });
  }
  try {
    const note = { text, createdAt: new Date(), servedBy: os.hostname() };
    const { insertedId } = await client.db(config.dbName).collection('notes').insertOne(note);
    return res.status(201).json({ _id: insertedId, ...note });
  } catch (err) {
    return next(err);
  }
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

function start() {
  // No `await client.connect()` here on purpose. In Swarm there is no
  // depends_on, so the api often starts before mongo is ready. Crashing on
  // that would burn through restart attempts; instead the driver connects on
  // the first query and /health reports 503 until mongo answers.
  const server = app.listen(config.port, () => {
    console.log(`api listening on ${config.port} (${os.hostname()})`);
  });

  // Swarm sends SIGTERM and waits stop_grace_period before SIGKILL.
  // Fail the health check first, let in-flight requests finish, then close
  // the Mongo pool so connections are not left half-open on the server.
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);
    const forceExit = setTimeout(() => process.exit(1), 15000);
    forceExit.unref();
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start();
