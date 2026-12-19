// src/app/wallet/model.js — owner 2026-12-19: my points as the page shows
// them. points = the relay's last word ({t:"wallet"}); gained = what this
// stay in a maze has brought so far (the relay adds it when I leave).
// line(place, gained) -> {key, args}: the place's lang key and its numbers.
const KEYS = {
  hud: { true: "wallet.hudGain", false: "wallet.hud" },
  map: { true: "wallet.mapGain", false: "wallet.map" },
};

export class WalletModel {
  #points = 0;   // a new player's wallet is empty until the relay says more

  onMsg(m){
    const ok = !!m && Number.isSafeInteger(m.points) && m.points >= 0;
    if (ok) this.#points = m.points;
    return ok;
  }

  line(place, gained){
    return { key: KEYS[place][gained > 0], args: { points: this.#points, gained } };
  }
}
