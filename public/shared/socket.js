export function connectSocket() {
  return window.io(window.location.origin, {
    path: '/socket.io',
    transports: ['websocket']
  });
}