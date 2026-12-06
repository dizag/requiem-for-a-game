# Админ страница

← [Числа](design-numbers.md) · Следваща: [Текстове и езици →](design-texts.md)

## Къде е
- Файл `admin.html` в корена; скриптът е `src/app/admin/main.js` (`admin.html:118`).
- Отваря се като `/admin.html` на същия адрес като играта (страниците се сервират като статични файлове — `server/http/routes.cjs:231-243`; на сървъра контейнерът `site` копира `admin.html` — `deploy/compose.prod.yml:47-53`).
- Текстовете са само на английски (`admin.html:2` `lang="en"`, ключове `admin.*` в `src/lang/en/admin.js`).

## Какво има
| Част | Какво показва | Шаблон |
|---|---|---|
| Вход | парола | `admLoginTpl` (`admin.html:63`) |
| Rooms | живите стаи: код, карта, вид, режим, играчи, състояние; бутон Watch за гледане | `admRoomTpl` (`:75`), платно `watchCv` (`:91`) |
| Game numbers | всички числа от `numbers-table.js`: име, стойност, вътрешна стойност, граници, бележка | `admGroupTpl`, `admNumberTpl` (`:64-65`) |
| Relay numbers | числата на relay-я | `admRelayTpl` (`:66`) |
| Maps | всеки лабиринт с картинка и факти | `admMapTpl`, `admFactTpl` (`:72-74`) |

## Важно
- **Само за четене.** Страницата показва числата, но не ги променя. За промяна се редактира `src/config/config.json` и се пуска отново.
- Вход: паролата се праща през същия сокет `/room` като `{t:"admin", pass}`; relay-ят я сверява с sha256 и сравнение без изтичане по време (`relay-admin.cjs:11-15`).
- Опити: 5 свободни, после изчакване от 2 s, което се удвоява до 1 час; при 30 грешки за минута входът се заключва за всички за 5 минути (`server/admin/admin-guard.cjs:36-61`; `src/config/relay-numbers.cjs:32-37`).
- Списъкът на стаите идва на всеки 1 s (`ADMIN_LIST_MS`, `server/config/relay-limits.cjs:94`).
- Без парола (PAC_ADMIN_PASS празна) входът не работи.

---
← [Числа](design-numbers.md) · Следваща: [Текстове и езици →](design-texts.md)
