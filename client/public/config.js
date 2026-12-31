// Settings read by the page at start-up. They can be edited after unzipping the web package.
//
// apiBase: address of the game server when it runs on another domain, e.g. 'https://api.example.com'.
//   Leave it empty when the page and the server share one host (the page then calls /api and /ws on that host).
window.GAME_CONFIG = {
  apiBase: '',
};
