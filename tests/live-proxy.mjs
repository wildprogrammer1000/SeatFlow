// HTTP is intercepted separately. Keep live connections on the same isolated API too.
export async function routeLive(page, api, blocked = false) {
  await page.addInitScript(
    ({ api, blocked }) => {
      window.liveTest = { blocked, frames: [], drop: false };
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(url, protocols) {
          const target = new URL(url);
          const live = target.pathname === "/api/live";
          const state = window.liveTest;
          super(
            live
              ? (state.blocked
                  ? "ws://127.0.0.1:1"
                  : api.replace(/^http/, "ws")) +
                  "/live" +
                  target.search
              : url,
            protocols,
          );
          if (!live) return;
          state.socket = this;
          this.addEventListener("message", (e) => {
            if (typeof e.data !== "string" || !e.data.startsWith('42["seats",'))
              return;
            state.frames.push(e.data);
            if (state.drop) {
              state.drop = false;
              e.stopImmediatePropagation();
            }
          });
        }
      };
    },
    { api, blocked },
  );
}
