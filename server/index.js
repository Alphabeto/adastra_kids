import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server as SocketServer } from 'socket.io';
import { port, getLocalIp } from './config.js';
import { loadContent } from './game/content.js';
import { activatePlayer, createInitialState, initializePlayers } from './game/state.js';
import { reduce } from './game/reducer.js';
import { buildPadView, buildScreenView } from './game/views.js';
import { resolvePadAction } from './game/actions.js';
import { generateGalaxy } from './game/galaxy.js';
import { assignKeyEvents } from './game/encounters.js';
import { assignSideQuests } from './game/side-quests.js';
import { loadSave, writeSave } from './game/save.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.locals.content = loadContent();
const content = app.locals.content;
const savePath = path.join(root, 'saves', 'game.json');
let gameState = loadSave(savePath, createInitialState, content);
const server = http.createServer(app);
const io = new SocketServer(server);

app.use('/fonts', express.static(path.join(root, 'public/fonts')));
app.use('/screen', express.static(path.join(root, 'public/screen')));
app.use('/pad', express.static(path.join(root, 'public/pad')));
app.use('/shared', express.static(path.join(root, 'public/shared')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/img', express.static(path.join(root, 'public/img')));
app.use('/audio', express.static(path.join(root, 'public/audio')));
app.use('/vendor', express.static(path.join(root, 'public/vendor')));

app.get('/screen', (_req, res) => res.sendFile(path.join(root, 'public/screen/index.html')));
app.get('/pad', (_req, res) => res.sendFile(path.join(root, 'public/pad/index.html')));
app.get('/config.json', (_req, res) => res.json({ narration: content.config.narration }));

let padSocket = null;

function publishViews() {
  writeSave(savePath, gameState);
  const screenView = buildScreenView(gameState, content, Boolean(padSocket));
  const padView = buildPadView(gameState, content);
  io.to('screen').emit('screen:view', screenView);
  if (padSocket) padSocket.emit('pad:view', padView);
  for (const screen of io.sockets.sockets.values()) {
    if (screen.rooms.has('screen') && screen.debugEnabled) {
      screen.emit('debug:view', { state: gameState, padView });
    }
  }
}

function handlePadAction(message) {
  const action = resolvePadAction(gameState, content, message);
  if (!action) return;
  if (action.type === 'REPLAY_INTRO') {
    io.to('screen').emit('screen:intro');
    return;
  }
  gameState = reduce(gameState, action, content);
  publishViews();
}

io.on('connection', socket => {

  socket.on('latency', (ack) => {
    //console.log('latency ping from', socket.id);
    ack();
  });

  socket.on('screen:join', () => {
    socket.join('screen');
    socket.emit('screen:config', { narration: content.config.narration });
    socket.emit('screen:view', buildScreenView(gameState, content, Boolean(padSocket)));
  });

  socket.on('screen:debug', enabled => {
    if (!socket.rooms.has('screen') || typeof enabled !== 'boolean') return;
    socket.debugEnabled = enabled;
    if (enabled) socket.emit('debug:view', { state: gameState, padView: buildPadView(gameState, content) });
  });

  socket.on('screen:debug:action', message => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled) return;
    handlePadAction(message);
  });

  socket.on('screen:debug:reset', () => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled) return;
    gameState = createInitialState(content);
    publishViews();
  });

  socket.on('screen:debug:item:add', itemId => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled || typeof itemId !== 'string') return;
    if (!content.items.some(item => item.id === itemId)) return;
    gameState = reduce(gameState, { type: 'DEBUG_ADD_ITEM', itemId }, content);
    publishViews();
  });

  socket.on('screen:debug:item:remove', itemId => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled || typeof itemId !== 'string') return;
    gameState = reduce(gameState, { type: 'DEBUG_REMOVE_ITEM', itemId }, content);
    publishViews();
  });

  socket.on('screen:debug:sideQuest:offer', questId => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled || typeof questId !== 'string') return;
    gameState = reduce(gameState, { type: 'DEBUG_FORCE_SIDE_QUEST_OFFER', questId }, content);
    publishViews();
  });

  socket.on('screen:debug:regenerate', seed => {
    if (!socket.rooms.has('screen') || !socket.debugEnabled || typeof seed !== 'string' || !seed.trim()) return;
    const length = gameState.length || 'normal';
    const galaxy = generateGalaxy(seed.trim(), content);
    const regenerated = {
      ...gameState,
      stage: 'GALAXY_MAP',
      length,
      seed: seed.trim(),
      galaxy,
      keyEventAssignments: assignKeyEvents(seed.trim(), galaxy, content),
      sideQuestAssignments: assignSideQuests(seed.trim(), galaxy, content),
      sideQuestNotice: null,
      activeSideQuest: null,
      sideQuestItems: [],
      retryCooldowns: {},
      collectedArtifacts: [],
      resolvedKeyEvents: [],
      revealedClues: [],
      clueLevels: {},
      selectedSystemId: galaxy.homeSystemId,
      currentSystemId: null,
      selectedPlanetId: null,
      selectedLocationId: null,
      currentPlanetId: null,
      currentLocationId: null,
      travel: null,
      fuel: content.config.ship.fuel,
      health: content.config.player.health,
      maxHealth: content.config.player.maxHealth,
      artifactScore: 0,
      interaction: null,
      site: null,
      encounterCounter: 0,
      jumpCounter: 0,
      rollCounter: 0,
      lastRoll: null,
      completedLocations: [],
      missionProgress: {},
      visitedPlanets: [],
      visitedStars: [],
      showStarPath: false,
      teamVisitedLocations: [],
      revealedHiddenPlaces: [],
      referralHops: {},
      referredClues: [],
      roomIndex: 0,
      turnIndex: 0,
      absoluteDay: 3546,
      gameDay: 1,
      timeUnits: content.config.timeUnits.start,
      position: { systemId: galaxy.homeSystemId, planetId: null, locationId: null }
    };
    gameState = activatePlayer(
      initializePlayers(regenerated, content.config.timeUnits),
      regenerated.characters[0]?.id
    );
    publishViews();
  });

  socket.on('pad:join', ({ token } = {}) => {
    if (padSocket && padSocket !== socket) padSocket.emit('pad:replaced');
    padSocket = socket;
    socket.padToken = token || socket.id;
    socket.join('pad');
    publishViews();
  });

  socket.on('pad:action', message => {
    if (socket !== padSocket) return;
    handlePadAction(message);
  });

  socket.on('disconnect', () => {
    if (socket === padSocket) {
      padSocket = null;
      publishViews();
    }
  });
});

server.listen(port, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log(`Pantalla: http://${ip}:${port}/screen`);
  console.log(`Mando:    http://${ip}:${port}/pad`);
});
