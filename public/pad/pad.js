import { connectSocket } from '/shared/socket.js';
import { renderControls } from '/shared/controls.js';

const status = document.querySelector('#status');
const playerName = document.querySelector('#playerName');
const controlsContainer = document.querySelector('#controls');
status.setAttribute('role', 'status');
status.setAttribute('aria-live', 'polite');

if (typeof window.io !== 'function') {
  status.textContent = 'No se ha podido cargar la conexión. Abre /pad desde el servidor del juego.';
  console.error('Socket.IO client script was not loaded.');
} else {
  const socket = connectSocket();
  let token = localStorage.getItem('padToken');
  if (!token) {
    if (typeof crypto.randomUUID === 'function') {
      token = crypto.randomUUID();
    } else {
      const randomPart = new Uint32Array(2);
      crypto.getRandomValues(randomPart);
      token = `pad-${Date.now()}-${randomPart[0].toString(36)}${randomPart[1].toString(36)}`;
    }
  }
  localStorage.setItem('padToken', token);
  let joinTimer;

  socket.on('connect', () => {
    status.textContent = 'Conectado; preparando el mando…';
    socket.emit('pad:join', { token });
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => {
      status.textContent = 'El servidor responde, pero no llega la vista del mando. Recarga /pad en la misma dirección que la pantalla.';
      console.error('Connected to Socket.IO, but the server did not send pad:view after pad:join.');
    }, 5000);
  });
  socket.on('disconnect', () => {
    clearTimeout(joinTimer);
    status.textContent = 'Conexión perdida. Intentando reconectar…';
    controlsContainer.replaceChildren();
  });
  socket.on('connect_error', error => {
    clearTimeout(joinTimer);
    status.textContent = `No se puede conectar. Comprueba que ${window.location.origin} corresponde al servidor del juego y que sigue activo.`;
    controlsContainer.replaceChildren();
    console.error('Pad Socket.IO connection failed:', error.message);
  });
  socket.on('pad:view', view => {
    clearTimeout(joinTimer);
    status.textContent = view.prompt;
    playerName.textContent = view.turn || 'Equipo';
    renderControls(controlsContainer, view.controls || [], (controlId, value) => {
      socket.emit('pad:action', {
        type: 'control',
        payload: { controlId, value }
      });
    });
  });
  socket.on('pad:replaced', () => {
    status.textContent = 'Este mando fue sustituido por otro móvil.';
    controlsContainer.replaceChildren();
  });
}

if ('wakeLock' in navigator) {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') await navigator.wakeLock.request('screen').catch(() => {});
  });
}
