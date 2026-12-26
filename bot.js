const http = require('http');
const mineflayer = require('mineflayer');
const config = require('./config.json');

const STEP_INTERVAL = 1500;
const JUMP_DURATION = 500;

let bot;
let reconnectAttempts = 0;
let reconnectTimer;
let movementTimer;
let jumpTimer;

function stopActions(currentBot) {
  clearTimeout(movementTimer);
  clearTimeout(jumpTimer);
  movementTimer = undefined;
  jumpTimer = undefined;

  try {
    currentBot.clearControlStates();
  } catch (err) {
    // Bağlantı artıq bağlanır ola bilər.
  }
}

function startMovement(currentBot) {
  let movementPhase = 0;
  currentBot.setControlState('sneak', true);

  function movementCycle() {
    if (bot !== currentBot || !currentBot.entity) return;

    switch (movementPhase) {
      case 0:
        currentBot.setControlState('forward', true);
        currentBot.setControlState('back', false);
        currentBot.setControlState('jump', false);
        break;
      case 1:
        currentBot.setControlState('forward', false);
        currentBot.setControlState('back', true);
        currentBot.setControlState('jump', false);
        break;
      case 2:
        currentBot.setControlState('forward', false);
        currentBot.setControlState('back', false);
        currentBot.setControlState('jump', true);
        jumpTimer = setTimeout(() => {
          if (bot === currentBot && currentBot.entity) {
            currentBot.setControlState('jump', false);
          }
        }, JUMP_DURATION);
        break;
      case 3:
        currentBot.setControlState('forward', false);
        currentBot.setControlState('back', false);
        currentBot.setControlState('jump', false);
        break;
    }

    movementPhase = (movementPhase + 1) % 4;
    movementTimer = setTimeout(movementCycle, STEP_INTERVAL);
  }

  movementTimer = setTimeout(movementCycle, STEP_INTERVAL);
}

function createBot() {
  const currentBot = mineflayer.createBot({
    host: config.serverHost,
    port: config.serverPort,
    username: config.botUsername,
    auth: 'offline',
    version: false,
    viewDistance: config.botChunk
  });
  bot = currentBot;

  let readyTimer;
  let stableTimer;
  let ended = false;

  currentBot.once('inject_allowed', () => {
    const sendsClientTickEndPacket = currentBot.supportFeature('sendsClientTickEndPacket');
    console.log(`[protocol] Mineflayer ${currentBot.version} (protocol ${currentBot.protocolVersion}), tick_end ${sendsClientTickEndPacket ? 'enabled' : 'not required'}.`);

    const writePacket = currentBot._client.write.bind(currentBot._client);
    let supplementedPackets = 0;
    let teleportConfirms = 0;
    currentBot._client.write = (name, packet) => {
      const result = writePacket(name, packet);
      if (sendsClientTickEndPacket && currentBot._client.state === 'play' && ['position', 'position_look', 'look', 'flying'].includes(name)) {
        writePacket('tick_end', {});
        supplementedPackets += 1;
        if (supplementedPackets <= 3) {
          console.log(`[protocol] ${name} followed by tick_end (#${supplementedPackets}).`);
        }
      }
      if (name === 'teleport_confirm' && teleportConfirms < 3) {
        teleportConfirms += 1;
        console.log(`[protocol] teleport_confirm #${teleportConfirms}: ${JSON.stringify(packet)}.`);
      }
      return result;
    };

    let receivedPositions = 0;
    currentBot._client.on('position', (packet) => {
      if (receivedPositions >= 3) return;
      receivedPositions += 1;
      console.log(`[protocol] server position #${receivedPositions}: ${JSON.stringify({ teleportId: packet.teleportId, x: packet.x, y: packet.y, z: packet.z, yaw: packet.yaw, pitch: packet.pitch })}.`);
    });
  });

  function clearSessionTimers() {
    clearTimeout(readyTimer);
    clearTimeout(stableTimer);
    clearTimeout(movementTimer);
    clearTimeout(jumpTimer);
  }

  currentBot.on('spawn', () => {
    clearTimeout(readyTimer);
    clearTimeout(stableTimer);
    stopActions(currentBot);

    stableTimer = setTimeout(() => {
      if (!ended && bot === currentBot) reconnectAttempts = 0;
    }, 60000);

    readyTimer = setTimeout(() => {
      if (ended || bot !== currentBot || !currentBot.entity) return;
      console.log(`✅ ${config.botUsername} 7/24 rejimində aktivdir!`);
    }, 3000);

    startMovement(currentBot);
  });

  currentBot.on('error', (err) => {
    console.error('⚠️ Error:', err);
  });

  currentBot.on('end', () => {
    if (ended) return;
    ended = true;
    clearSessionTimers();
    if (bot === currentBot) bot = undefined;
    console.log('⛔️ Bot Disconnected! Yenidən qoşulur...');
    if (reconnectTimer) return;

    const delay = Math.min(5000 * 2 ** reconnectAttempts, 60000);
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      createBot();
    }, delay);
  });
}

// ================= UPTIMEROBOT ÜÇÜN WEB SERVER =================
function startKeepAliveServer() {
  const port = process.env.PORT || 8080;
  http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Minecraft Bot 7/24 aktivdir!');
  }).listen(port, '0.0.0.0', () => {
    console.log(`🌐 Keep-alive server ${port} portunda işə düşdü.`);
  });
}

// ================= BAŞLANĞIC =================
startKeepAliveServer();
createBot();
