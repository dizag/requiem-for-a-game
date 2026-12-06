# Текстове и езици

← [Админ страница](design-admin.md) · Следваща: [Визуална посока →](design-visual.md)

## Правилото
- Ядрото на играта не съдържа текст. То дава **ключ**, напр. `w.msg = "siege.mazeTaken"` (`src/plugins/siege/siege-rules.js:124`).
- Страницата превежда ключа с `t(key, args)` (`src/lang/index.js`).
- Отказите от relay-я също са ключове: `{t:"refused", key, args}` (`server/protocol/wire.cjs:8-17`).

## Файловете
| Файл | Какво |
|---|---|
| `src/lang/index.js` | `t()`, `setLang()`, `KEYS`. Търси в избрания език, после в английския, после показва самия ключ |
| `src/lang/en.js` | главният файл, сглобява `src/lang/en/*.js` |
| `src/lang/en/game.js`, `command.js`, `lobby.js`, `world.js`, `net.js`, `admin.js`, `account.js` | английските текстове по области |
| `src/lang/bg.js` | български превод (може да липсват ключове) |

## Нови и махнати ключове (команди от разстояние)
| Ключ | Английски | Български | Къде |
|---|---|---|---|
| `siege.map` | MAP | КАРТА | бутон в лентата за тревога, отваря картата на света (`src/lang/en/lobby.js:17`) |
| `siege.jump` | ALERT (F) | ТРЕВОГА (F) | бутон в лентата за тревога, скача до нападнатия лабиринт (`src/lang/en/lobby.js:18`) |
| `cmd.jump` | ALERT (F) | ТРЕВОГА (F) | същият скок, но в командния панел (`src/lang/en/command.js:10`) |
| `hud.carry` | PACKAGE · take it to the goal | ПРАТКА · занеси я до целта | иконата на носената пратка в HUD (`src/lang/en/game.js:30`) |

Махнати: `siege.defend` (старият бутон DEFEND; на мястото му са MAP и ALERT) и `net.seatFree` (редът „мястото е свободно“ вече не се показва).

## Избор на език
- По подразбиране английски.
- `?lang=bg` в адреса избира български (`src/app/main.js:56-58`).
- Изборът не се пази никъде (`src/lang/index.js:4`).

## Как текстът влиза в страницата
- HTML-ът е в `<template>`-и в `index.html` и `admin.html`. Елемент с `data-t="ключ"` получава преведения текст; `data-t-placeholder` — подсказката на поле (`src/app/account/view.js:6,51`).
- В JS няма HTML (вижте [Стил](ops-style.md)).

## Заместители
`{name}` в текста се заменя от `args`: `t("portal.fee", {fee, you})` (`src/lang/index.js:17-21`; `src/app/portal/model.js:63-65`).

## Как да добавите нов текст
1. Измислете ключ: `област.нещо`.
2. Добавете го в съответния `src/lang/en/<област>.js`.
3. По желание — в `src/lang/bg.js`.
4. В кода: ядрото дава ключа, изгледът вика `t()` или ползва `data-t`.

---
← [Админ страница](design-admin.md) · Следваща: [Визуална посока →](design-visual.md)
