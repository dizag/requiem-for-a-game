// src/lang/en/world.js — English texts: the world map, portals, shop, fee, artifacts and delivery.
// Merged by src/lang/en.js in a fixed order (Object.keys order).
export default {
  // world-map Task 10: the portal's choice and pay panels, the owner's transit notice
  "portal.whose": "{name}'s maze",
  "portal.empty": "Empty maze",
  "portal.mine": "Your maze",
  "portal.attack": "ATTACK",
  "portal.transit": "TRANSIT",
  "portal.fee": "Transit costs {fee} points. You have {you}.",
  "portal.pay": "PAY",
  "portal.cancel": "BACK",
  // economy Task 13: whom a portal faces (the owner's stats)
  "portal.stats.owner": "Owner: {name}",
  "portal.stats.fee": "Transit fee: {fee} points",
  "portal.stats.def": "Attacks defended: {n}",
  "portal.stats.held": "Mazes held: {n}",
  "transit.note": "{name} is passing through your maze",
  "transit.unleash": "GHOSTS ATTACK",
  // world-map Task 11: the page's world map
  "map.title": "World map",
  "map.here": "You are here",
  "map.toggle": "MAP",
  // economy Task 14: the shop window and the owner's fee field
  "shop.title": "Shop",
  "shop.bomb": "Bomb",
  // the artifacts (art.<type>, src/config/artifacts.json): a pack slot's name
  "art.bombs": "Bombs",
  "art.shield": "Shield",
  "art.speed": "Speed boots",
  "art.dash": "Dash",
  "art.jump": "Jump",
  "art.life": "Extra life",
  "shop.rescue": "Rescue",
  "shop.price": "{price} points",
  "shop.balance": "You have {points} points.",
  "shop.buy": "Buy",
  "shop.close": "Close",
  "fee.label": "Your transit fee",
  "fee.save": "Save",
  "fee.saved": "Fee set to {fee}.",
  // economy Task 15: the delivery window (the taker's only) and the package
  "mission.title": "Delivery",
  "mission.to": "Take it to {label}",
  "mission.follow": "Follow the glowing door 📦 · {n} mazes to go",
  "mission.follow1": "Follow the glowing door 📦 · the next maze",
  "mission.wayHere": "Where: this maze",
  "mission.wayAt": "Where: square {x}, {y}",
  "mission.reward": "Reward: {reward} points",
  "mission.left": "Time left: {min}:{sec}",
  "mission.paid": "Delivered! +{reward} points",
  "mission.gone": "The package is gone.",
  "pickup.package": "Package",
};
