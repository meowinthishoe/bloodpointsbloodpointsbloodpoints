'use strict';
// Talks to the Discord app on this computer, over the pipe it has open for that,
// to show something on your profile. Nothing goes over the internet from here.
const net = require('node:net');
const path = require('node:path');

// The application this is at Discord (discord.com/developers/applications). It is
// the same for everybody, and no secret. The name it has there is not shown,
// because presence.js gives one.
const APP = '1585634386890588285';
const [HELLO, FRAME, CLOSE, PING, PONG] = [0, 1, 2, 3, 4];
const WAIT = 5000;
const MOST = 1 << 20; // bytes in one message

function pipes(platform = process.platform, env = process.env) {
  const names = Array.from({ length: 10 }, (_, i) => `discord-ipc-${i}`);
  if (platform === 'win32') return names.map((n) => `\\\\?\\pipe\\${n}`);
  const dir = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || '/tmp';
  return names.map((n) => path.join(dir, n));
}

function pack(op, data) {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Calls `onMessage(op, data)` for each whole message in what comes in, however it is cut up. */
function unpack(onMessage, onNonsense) {
  let buffer = Buffer.alloc(0);
  return (more) => {
    buffer = Buffer.concat([buffer, more]);
    while (buffer.length >= 8) {
      const [op, size] = [buffer.readInt32LE(0), buffer.readInt32LE(4)];
      if (size < 0 || size > MOST) {
        onNonsense();
        return;
      }
      if (buffer.length < 8 + size) return;
      const text = buffer.toString('utf8', 8, 8 + size);
      buffer = buffer.subarray(8 + size);
      let data = {};
      try { data = JSON.parse(text) || {}; } catch { /* an empty message */ }
      onMessage(op, data);
    }
  };
}

const open = (address) => new Promise((resolve) => {
  const socket = net.connect(address);
  socket.once('connect', () => resolve(socket));
  socket.on('error', () => resolve(null)); // Stays on, so an error later doesn't end the app.
});

/** `onProblem(message)` hears when Discord refuses what it was told, and null when it takes it. */
function createDiscord({ paths = pipes(), pid = process.pid, app = APP, onProblem = () => {} } = {}) {
  let socket = null; // once Discord said it is ready
  let told = null; // the last activity it got, as text
  let asked = 0;
  let queue = Promise.resolve(false); // one at a time, so there is never a second connection

  function hello(s) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('Discord did not answer.')), WAIT);
      const fail = (e) => {
        clearTimeout(timer);
        s.destroy();
        reject(e);
      };
      s.on('close', () => {
        if (socket === s) { socket = null; told = null; }
        fail(new Error('Discord closed the connection.'));
      });
      s.on('data', unpack((op, data) => {
        if (op === PING) s.write(pack(PONG, data));
        else if (op === CLOSE) fail(new Error(`Discord refused: ${data.message || data.code}`));
        else if (data.evt === 'READY') {
          clearTimeout(timer);
          resolve(s);
        } else if (data.cmd === 'SET_ACTIVITY') onProblem(data.evt === 'ERROR' ? `Discord refused: ${data.data?.message || 'no reason given'}` : null);
      }, () => fail(new Error('Discord sent something this version does not understand.'))));
      s.write(pack(HELLO, { v: 1, client_id: app }));
    });
  }

  async function connect() {
    for (const address of paths) {
      const s = await open(address);
      if (s) return hello(s);
    }
    return null;
  }

  async function show(activity) {
    if (!socket) {
      if (!activity) return false;
      socket = await connect();
      if (!socket) return false;
      socket.unref();
    }
    const text = JSON.stringify(activity);
    if (text !== told) {
      told = text;
      asked += 1;
      socket.write(pack(FRAME, { cmd: 'SET_ACTIVITY', args: { pid, activity }, nonce: String(asked) }));
    }
    return true;
  }

  return {
    /** Puts `activity` on your profile, or takes it off with null. Resolves to whether Discord is open; rejects when it refuses. */
    show(activity) {
      const next = queue.then(() => show(activity));
      queue = next.catch(() => {});
      return next;
    },
  };
}

module.exports = { createDiscord, pack, pipes, unpack };
