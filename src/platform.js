// Poki SDK bridge (user decision 2026-12-02: Poki first; method from 迷宫填色 / 元素精灵消消乐 src/platform.js).
// The SDK script is only injected into the Poki build (tools/build_poki.py): in local development and in the iOS app
// window.PokiSDK is absent and every call is a no-op. Events per developers.poki.com/guide/sdk-html5:
// init -> gameLoadingFinished; gameplayStart on the first real input and after each break; gameplayStop at every
// interruption (verdict, menu); commercialBreak only when the player heads back into play (next order, retry), with
// sound muted and input locked. Never two equal events in a row; nothing fires while an ad plays.
const sdk = () => window.PokiSDK;
let playing = false;

export const platform = {
  adActive: false,
  async init() {
    if (!sdk()) return;
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) try { sdk().setDebug(true); } catch (_) { /* older SDK */ }   // local test of the Poki build
    try { await sdk().init(); } catch (_) { /* ad blocker: the game still runs, ads just never play */ }
  },
  loaded() { try { sdk()?.gameLoadingFinished(); } catch (_) { /* no SDK */ } },
  start() { if (!playing && !this.adActive && sdk()) { playing = true; try { sdk().gameplayStart(); } catch (_) { /* no SDK */ } } },
  stop() { if (playing && sdk()) { playing = false; try { sdk().gameplayStop(); } catch (_) { /* no SDK */ } } },
  get playing() { return playing; },
  // Poki decides whether an ad actually plays (it throttles them); the game only offers the break.
  // One break at a time: a second request while one plays waits for that one instead of starting another.
  ad(sfx) {
    if (!sdk()) return Promise.resolve();
    if (this.adRun) return this.adRun;
    this.stop(); this.adActive = true; sfx.adMute(true);
    this.adRun = (async () => {
      try { await sdk().commercialBreak(); } catch (_) { /* no ad */ }
      sfx.adMute(false); this.adActive = false; this.adRun = null;
    })();
    return this.adRun;
  },
  // the Poki pill (its back-to-Poki button, top left on phones) would cover the progress counter and the order note:
  // in portrait it goes down to the shelves beside the cauldron, in landscape to the middle of the left column
  pill(portrait) {
    if (portrait === this.pillPortrait) return;       // only when the orientation changes, not on every relayout
    this.pillPortrait = portrait;
    try { sdk()?.movePill?.(portrait ? 33 : 50, 0); } catch (_) { /* no SDK */ }
  },
};
